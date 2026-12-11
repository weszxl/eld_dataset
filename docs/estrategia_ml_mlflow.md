# Estratégia de Machine Learning, Assertividade e MLflow

Este guia define a arquitetura de modelagem da **Dupla 2 (`src/ml/`)**, o pré-processamento oficial do Dataset Gold e o plano de experimentos no **MLflow** para comprovar a assertividade do modelo sem vazamento de dados (*data leakage*).

---

## 1. Entrada e Pré-Processamento Oficial (`2.249` zonas `viavel_ml`)

**Arquivo de entrada:** `data/4_gold/dataset_zonas_poa.gpkg` (`3.166` zonas totais).

1. **Filtragem de viabilidade:** treinar e clusterizar **exclusivamente** nas **`2.249` zonas com `viavel_ml == True`** (`extensao_viaria_metros > 0` e `inviavel_relevo == False`). As outras `917` zonas (`876` sem vias + `41` com declividade `> 8%`) não entram no treino, mas voltam na exportação final do GeoJSON com `cluster_id = -1` e `nivel_prioridade` explícito.
2. **Tratamento de nulos dentro de `viavel_ml` (nunca imputar `0` cego):**
   - `declividade_media_pct` (`368` nulos = `16,4%`, vias sem nome no OSM): imputar pela **média dos hexágonos vizinhos contíguos** (ou mediana do `bairro_referencia` como fallback) apenas na matriz de ML, registrando a flag `declividade_imputada`.
   - `score_fluxo_motorizado` (`66` nulos = `2,9%`): preencher com `1.0` (menor nível viário) ou mediana local.
   - `renda_mediana_resp` / `indice_vulnerabilidade_social` (`5` nulos = `0,2%`) e `pct_idosos` (`25` nulos = `1,1%`): imputar pela **mediana do `bairro_referencia`** (fallback: mediana global de `viavel_ml`).
3. **Transformação de assimetria (`log1p`) antes de padronizar:**
   - Aplicar `np.log1p()` em variáveis com cauda longa (confirmar na `01_eda_gold.ipynb`): `densidade_hab_km2`, `populacao_total`, `comercios_por_km2_bairro`, `qtd_acidentes_ciclistas`, `indice_gravidade_total`, `qtd_paradas_terminais_tp`, `qtd_polos_geradores`, `distancia_ciclovia_km`.
   - Escalonar com `StandardScaler` ou `RobustScaler` (comparar ambos no MLflow) **apenas dentro do `Pipeline`** (nunca antes do split de validação cruzada!).

### Features candidatas por pilar (evitando colinearidade redundante)
- **Pilar 1 (Segurança):** `indice_gravidade_total`, `velocidade_media_vias_kmh`, `densidade_cruzamentos_km2`, `score_fluxo_motorizado` *(evitar colocar `qtd_acidentes`, `qtd_feridos` e `indice_gravidade` todos juntos se a correlação for `> 0.95`)*.
- **Pilar 2 (Acesso e Inclusão):** `densidade_hab_km2`, `indice_vulnerabilidade_social`, `pct_idosos`, `dist_ubs_m`, `dist_hosp_urg_m`, `dist_esc_pub_m`, `dist_assist_m` *(lembrar: renda e FCU já estão dentro de `indice_vulnerabilidade_social` — escolher ou o índice composto ou `renda_mediana_resp` + `pct_area_fcu` separados, nunca os dois juntos)*.
- **Pilar 3 (Transporte):** `qtd_paradas_terminais_tp` (e/ou `qtd_terminais_tp`).
- **Pilar 4 (Meio Ambiente/Relevo):** `pct_area_verde`, `declividade_media_pct`.
- **Pilar 5/6 (Polos e Conectividade):** `qtd_polos_geradores`, `comercios_por_km2_bairro`, `km_ciclovias_existentes`, `distancia_ciclovia_km`.

---

## 2. Arquitetura em 2 Etapas (Por Que Não Supervisionado + Random Forest?)

No mundo real não existe uma coluna oficial da prefeitura com a nota pronta juntando os 6 pilares. Por isso a modelagem funciona em **duas etapas complementares**:

1. **Etapa 1 — Não Supervisionada (`src/ml/clustering.py`):**
   - **KDE / DBSCAN** nos `1.549` pontos de acidentes (`limpo_03`) → identifica os focos históricos reais (`is_hotspot_acidentes`).
   - **Clusterização (`K-Means`, `HDBSCAN` ou `GMM`)** sobre as `2.249` zonas `viavel_ml` com **todos os 6 pilares padronizados** → descobre os perfis reais de Porto Alegre (`cluster_id` e `perfil_zona`), garantindo que nenhum pilar domine sozinho.
   - **Saída intermediária:** `data/4_gold/zonas_clusterizadas.csv` (unida por `id_zona` com `dataset_zonas_poa.gpkg`).

2. **Etapa 2 — Supervisionada com Random Forest (`src/ml/train_mlflow.py`):**
   - Usa o `cluster_id` como variável alvo (`y`) em um `RandomForestClassifier` para:
     1. **Explicabilidade (`Feature Importance` e SHAP):** identificar globalmente e **por hexágono** quais fatores mais puxaram a região para o perfil crítico (`principais_motivos` no tooltip do site).
     2. **Probabilidade contínua (`predict_proba`):** gerar `prob_cluster_critico_rf` (`0` a `1`) para quebrar empates dentro do mesmo cluster e compor o ranking `score_prioridade` (`0–100`).
     3. **Generalização/Simulação:** classificar automaticamente futuras atualizações de dados sem refazer a clusterização.

### Regra Clara: Classificação vs. Regressão (Evitar Circularidade!)
- **Classificação (`RandomForestClassifier`):**
  - Usada no **modelo explicativo (`y = cluster_id`)** e na **validação externa de assertividade (`y = is_hotspot_acidentes`)**.
- **Regressão (`RandomForestRegressor`):**
  - **Válida** na validação externa se o alvo for um fato contínuo real externo — por exemplo `y = np.log1p(indice_gravidade_total)` **removendo todas as colunas de acidentes/feridos/fatais de `X`** (medindo `RMSE`, `MAE`, `R²` e Spearman em `GroupKFold`).
  - **Proibida (circular):** nunca criar uma fórmula `score = w1*X1 + w2*X2 + ...` e treinar um `RandomForestRegressor` usando os mesmos `X1, X2, ...` para prever `score` — isso gera `R² ≈ 0.99` falso (*data leakage*).

---

## 3. Plano de Experimentos e Assertividade no MLflow

Adicionar `mlflow` ao `requirements.txt` e configurar o tracking local com SQLite (`mlflow.set_tracking_uri("sqlite:///mlflow.db")`). Manter **3 experimentos separados** no MLflow para que a defesa na banca seja irrefutável:

| Experimento MLflow | O que testa | Validação | Métricas Logadas | Artefatos Logados |
| :--- | :--- | :--- | :--- | :--- |
| **`01_clusterizacao_pilares`** | `K-Means` (`k=3..6`), `GMM`, `HDBSCAN` × `StandardScaler`/`RobustScaler` | Qualidade interna dos clusters | `silhouette_score`, `davies_bouldin_score`, `calinski_harabasz_score`, `n_clusters`, `min_cluster_size` | Gráfico do cotovelo, perfil médio (heatmap dos centroides por pilar), mapa de clusters |
| **`02_assertividade_externa_risco`** | `RandomForest` vs. `GradientBoosting` vs. `LogisticRegression` prevendo **`is_hotspot_acidentes`** (Classificação) ou **`log1p(indice_gravidade_total)`** (Regressão) **SEM colunas de acidentes em `X`** | **`GroupKFold(n_splits=5)` agrupado por `bairro_referencia`** *(validação espacial real!)* | Classificação: `roc_auc`, `pr_auc`, `f1`, `recall`, `precision` · Regressão: `rmse`, `mae`, `r2`, `spearman` | Curva ROC/PR, Matriz de Confusão, Feature Importance, modelo salvo |
| **`03_rf_explicativo_clusters`** | `RandomForestClassifier` (tuning de `n_estimators`, `max_depth`, `min_samples_leaf`, `class_weight='balanced'`) com **`y = cluster_id`** | `StratifiedKFold(n_splits=5)` | `f1_macro`, `balanced_accuracy`, `roc_auc_ovr` | Matriz de Confusão, gráfico `Feature Importance` / SHAP summary, modelo final registrado |

> **Como defender na banca:** o **Experimento 2** prova a **assertividade real** do conjunto de features urbanas contra dados reais da EPTC (sem vazamento, validado em bairros que o modelo nunca viu no treino); o **Experimento 1** prova a separação matemática dos perfis integrando todos os 6 pilares; e o **Experimento 3** gera a explicabilidade por hexágono e o ranking final para a plataforma Web.

---

## 4. Definição do `score_prioridade`, `nivel_prioridade` e `principais_motivos`

Na etapa de exportação (`src/ml/predict.py`):

1. **`score_prioridade` (`0` a `100`):** calculado para as `2.249` zonas `viavel_ml` combinando a probabilidade do(s) cluster(s) prioritário(s) prevista pelo RF (`prob_cluster_critico_rf`) e o **bônus de déficit cicloviário** (`km_ciclovias_existentes == 0` / `distancia_ciclovia_km`) reescalonado via min-max ou rank percentil para `[0, 100]`.
2. **`nivel_prioridade` (6 categorias exatas para os filtros do site):**
   - Se `inviavel_relevo == True` → **`"Inviável - Relevo"`** (`score_prioridade = 0.0`)
   - Else if `extensao_viaria_metros == 0` → **`"Sem Malha Viária"`** (`score_prioridade = 0.0`)
   - Else (entre as `2.249` zonas viáveis, por faixa/quantil do `score_prioridade`):
     - `>= 75` (ou top 15%) → **`"Crítica"`**
     - `50–74.9` → **`"Alta"`**
     - `25–49.9` → **`"Média"`**
     - `< 25` → **`"Baixa"`**
3. **`principais_motivos`:** top 3 variáveis com maior contribuição positiva na célula (via SHAP local ou maiores `z-scores` ponderados pela importância do RF), traduzidas para português legível (ex.: `"Alta gravidade de acidentes, Alta vulnerabilidade social, 0 km de ciclovia"`).

---

## 5. Decisões em Aberto para a Dupla 2 Fechar Experimentalmente

- Escolha final de `k` (`3, 4, 5 ou 6`) e algoritmo de clusterização (guiada pelo Experimento 1 no MLflow + leitura urbana no mapa de POA).
- Definir na `01_eda_gold.ipynb` se usa `indice_vulnerabilidade_social` ou `renda_mediana_resp` + `pct_area_fcu` separados na matriz de clusterização.
- Confirmar pesos entre `prob_cluster_critico_rf` e déficit cicloviário no `score_prioridade` validando no mapa se bairros periféricos vulneráveis + eixos críticos de segurança aparecem equilibrados no Top 20.
- Expandir `tests/test_ml.py` (já ativo para anti-leakage e pré-processamento) quando `predict.py` for implementado, validando `3.166` linhas preservadas, `0` nulos no Grupo C, `score_prioridade` em `[0, 100]` e todas as `41` zonas `inviavel_relevo` marcadas como `"Inviável - Relevo"`.

---

## 6. Histórico de Iterações e Melhorias (v1 → v2)

Registro objetivo dos resultados medidos em cada ciclo e dos ajustes retroalimentados entre **Dupla 2 (ML)** e **Dupla 1 (Dados)**.

### Iteração v1 — Baseline Validado (Concluída)

| Etapa | Script / Entrega | Resultados Medidos | Conclusão |
| :--- | :--- | :--- | :--- |
| **Dataset Gold v1** | `src/pipeline/aggregate_pillars.py` → `data/4_gold/dataset_zonas_poa.gpkg` | `3.166` zonas (`2.249` `viavel_ml`), `42` colunas, `100%` dos `1.549` acidentes (`1.640` gravidade), `99,99%` da população (`1.329.874` hab) | Base espacial consistente; `10/10` testes de contrato verdes. |
| **Assertividade Externa (MLflow Exp. 2)** | `src/ml/eval_assertividade.py` (`02_assertividade_externa_risco`, MLflow `2.22.5`) | `RandomForestClassifier`: **`ROC-AUC = 0,8948 ± 0,0152`**, **`PR-AUC = 0,5819`** (`4,2×` acaso), **`Recall @ Top 20% = 66,8%`** (em bairros inéditos) vs. `GradientBoosting` (`0,8860`), `LogisticRegression` (`0,8854`) e `RandomForestRegressor` (`R² = 0,4469`, `Spearman = 0,5957`) | **Classificação com `RandomForestClassifier`** confirmada como motor vencedor; **todos os 6 pilares** apareceram no Top 12 de *Feature Importance*; `181` zonas de risco latente identificadas. Modelo registrado como `poa_ciclovias_risco_rf v1`. |
| **Clusterização v1 (MLflow Exp. 1)** | `src/ml/clustering.py` → `data/4_gold/zonas_clusterizadas.csv` | `K-Means (k=4)`: `Silhouette = 0,176`, `448` hotspots KDE/DBSCAN. Separou bem **Cluster `0` (`Alto Risco Viário`, `697` zonas, `84%` da gravidade)** e **Cluster `3` (`Crítica: Alta Vulnerabilidade + Déficit`, `341` zonas, `1.091` hab/hex, `31,9%` FCU)** | Perfis críticos fiéis à geografia real de Porto Alegre, mas revelou **4 gargalos** claros para a v2. |

### Gargalos Identificados na v1 → Ações da Iteração v2 (Em andamento)

| # | Gargalo encontrado na v1 | Evidência concreta | Responsável | Correção definida para v2 |
| :-: | :--- | :--- | :---: | :--- |
| 1 | **`368` `NaN` em `declividade_media_pct` dentro de `viavel_ml`** *(não eram zeros perdidos)* | `344` hexágonos só possuem vias sem `name` no OSM (`path`/`service`/`track`) e `24` têm vias ausentes no CSV (ex.: `Avenida Dique`, becos `< 80 m`). `876` outros `NaN` são áreas sem vias (`viavel_ml == False`, ex.: várzea do Sarandi e pista do Aeroporto). | **Dupla 1** | Substituir imputação por mediana global por **IDW espacial em `EPSG:31982`** (`k=6`, raio `500 m`) + fallback mediana do bairro (sem preencher com `0`, preservando flag `declividade_origem`), sempre filtrando `viavel_ml == True` e fazendo `reset_index(drop=True)` antes do cálculo de `missing`. |
| 2 | **Colinearidade / dupla contagem de pilares na clusterização** | Nos reports de `clustering.py`, apenas remover duplicatas de acidentes (`sem_acid_dup`) elevou o `Silhouette` de `0,176` para `0,211` (`k=3`) e `0,179` (`k=4`). `renda` + `pct_area_fcu` + `indice_vulnerabilidade_social` estavam triplicando o peso de vulnerabilidade. | **Dupla 1 + Dupla 2** | Validar pares com `|ρ| > 0,85` na matriz de **Correlação de Spearman** (nunca Covariância `.cov()`) e manter apenas uma representante por eixo redundante. |
| 3 | **Rótulos invertidos entre Cluster `1` e Cluster `2`** | O **Cluster `1`** (Extremo Sul/rural: Boa Vista do Sul, Lageado, Lami — apenas `40` hab/hex e `0%` hotspots) recebeu `"Moderada"` porque a distância à ciclovia (`6,14 km`) inflou `deficit`, enquanto o **Cluster `2`** (transição urbana com `196` hab/hex) ficou como `"Baixa / Atendida"`. | **Dupla 2** (`clustering.py`) | Ajustar `nomear_perfis()` para ponderar déficit pela demanda real, garantindo que zonas rurais de baixa densidade não fiquem acima de bairros urbanos residenciais. |
| 4 | **Recorte territorial do `Arquipélago` (`376/377` hexágonos com `extensao_viaria_metros = 0`)** | Extração do grafo ciclável OSM (`limpo_06`/`limpo_07`) excluiu a ponte da BR-290/Freeway e desconectou as ilhas (`6.414` moradores). | **Documentação** | Mantido como recorte metodológico oficial (inexistência de travessia cicloviária pela ponte da Freeway), registrado para transparência na banca. |

### Próximo Marco (Fechamento v2)
- Assim que a **Dupla 1** publicar a v2 do Dataset Gold e a **Dupla 2** reexecutar `clustering.py --mlflow --oficial`, rodar `train_clusters_rf.py` (`03_rf_explicativo_clusters`) e `predict.py` para comparar **v1 vs. v2 no MLflow** e exportar o **`mapa_prioridade_poa.geojson`** definitivo para a **Dupla 3 (Web)**.
