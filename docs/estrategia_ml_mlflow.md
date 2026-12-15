# Estratégia de Machine Learning, Assertividade e MLflow

Este guia define a arquitetura de modelagem da **Dupla 2 (`src/ml/`)**, o pré-processamento oficial do Dataset Gold e o plano de experimentos no **MLflow** para comprovar a assertividade do modelo sem vazamento de dados (*data leakage*).

---

## 1. Entrada e Pré-Processamento Oficial (`2.249` zonas `viavel_ml`)

**Arquivo de entrada:** `data/4_gold/dataset_zonas_poa.gpkg` (`3.166` zonas totais).

1. **Filtragem de viabilidade:** treinar e clusterizar **exclusivamente** nas **`2.249` zonas com `viavel_ml == True`** (`extensao_viaria_metros > 0` e `inviavel_relevo == False`). As outras `917` zonas (`876` sem vias + `41` com declividade `> 8%`) não entram no treino, mas voltam na exportação final do GeoJSON com `cluster_id = -1` e `nivel_prioridade` explícito.
2. **Tratamento de nulos dentro de `viavel_ml` (nunca imputar `0` cego):**
   - `declividade_media_pct_imputada` (**`0` nulos** em `viavel_ml` — **já resolvido no Gold v2** em `aggregate_pillars.py`): preserva integralmente os `1.881` valores medidos e imputa os `368` ausentes via **IDW espacial (`k=6`, raio `1.000 m`, `EPSG:31982`)** (`328` zonas) + fallback mediana do bairro (`40` zonas), rastreado em `declividade_origem`. Use sempre `declividade_media_pct_imputada` no ML (nunca `declividade_media_pct` crua).
   - `score_fluxo_motorizado` (`66` nulos = `2,9%`): preencher dentro do `Pipeline` com mediana (`SimpleImputer`) ou `1.0` (menor nível viário).
   - `renda_mediana_resp` / `indice_vulnerabilidade_social` (`5` nulos = `0,2%`) e `pct_idosos` (`25` nulos = `1,1%`): imputar pela mediana (ou mediana do `bairro_referencia`) dentro do `Pipeline`.
3. **Transformação de assimetria (`log1p`) antes de padronizar:**
   - Aplicar `np.log1p()` nas variáveis de cauda longa confirmadas na `01_eda_gold.ipynb`: `indice_gravidade_total`, `densidade_cruzamentos_km2`, `densidade_hab_km2`, `qtd_paradas_terminais_tp`, `pct_area_verde`, `qtd_polos_geradores`, `comercios_por_km2_bairro`, `km_ciclovias_existentes`, `distancia_ciclovia_km`.
   - Escalonar com `StandardScaler` ou `RobustScaler` (comparar ambos no MLflow) **apenas dentro do `Pipeline`** (nunca antes do split de validação cruzada!).

### 18 Features Selecionadas na EDA Gold v2 (`SELECTED_FEATURES`, max `|ρ| = 0,82`)
Lista ortogonal fechada em `notebooks/ml_experiments/01_eda_gold.ipynb` (reduzida de `27` para `18` colunas via Spearman, eliminando dupla contagem de acidentes e tripla contagem de vulnerabilidade):
- **Pilar 1 (Segurança):** `indice_gravidade_total`, `velocidade_media_vias_kmh`, `densidade_cruzamentos_km2`, `score_fluxo_motorizado` *(removidas por colinearidade `|ρ| >= 0,92`: `qtd_acidentes_ciclistas`, `qtd_feridos_ciclistas`, `qtd_fatais_ciclistas`, `qtd_cruzamentos`, `extensao_viaria_metros`)*.
- **Pilar 2 (Acesso e Inclusão):** `densidade_hab_km2`, `indice_vulnerabilidade_social`, `pct_idosos`, `dist_ubs_m`, `dist_hosp_urg_m`, `n_esc_pub_2km`, `dist_assist_m` *(removidas por redundância: `populacao_total`, `renda_mediana_resp`, `pct_area_fcu` e `dist_esc_pub_m`)*.
- **Pilar 3 (Transporte):** `qtd_paradas_terminais_tp` *(removida `qtd_terminais_tp`, subconjunto da primeira)*.
- **Pilar 4 (Meio Ambiente/Relevo):** `declividade_media_pct_imputada`, `pct_area_verde`.
- **Pilar 5/6 (Polos e Conectividade):** `qtd_polos_geradores`, `comercios_por_km2_bairro`, `km_ciclovias_existentes`, `distancia_ciclovia_km`.

---

## 2. Arquitetura em 2 Etapas (Por Que Não Supervisionado + Random Forest?)

No mundo real não existe uma coluna oficial da prefeitura com a nota pronta juntando os 6 pilares. Por isso a modelagem funciona em **duas etapas complementares**:

1. **Etapa 1 — Não Supervisionada (`src/ml/clustering.py`):**
   - **KDE / DBSCAN** sobre os centroides ponderados por `qtd_acidentes_ciclistas` (aproximação autônoma que não depende de `data/3_done/limpo_03`, transparente na apresentação) → identifica os focos históricos reais (`is_hotspot_acidentes` e `kde_acidentes`).
   - **Clusterização (`K-Means`, `HDBSCAN` ou `GMM`)** sobre as `2.249` zonas `viavel_ml` com **as `18` features ortogonais (`SELECTED_FEATURES`) dos 6 pilares** → descobre os perfis reais de Porto Alegre (`cluster_id` e `perfil_zona`), garantindo que nenhum pilar domine sozinho.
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

## 5. Decisões Fechadas e em Aberto para a Dupla 2

- ✅ **Fechada na `01_eda_gold.ipynb`:** manter `indice_vulnerabilidade_social` (removendo `renda_mediana_resp` e `pct_area_fcu` da matriz de clusterização/RF para evitar peso triplicado) e usar `declividade_media_pct_imputada` (Gold v2).
- ✅ **Fechada na Clusterização v2 (`src/ml/clustering.py`):** adotar **`K-Means (k=5)` + `log1p` (13 colunas assimétricas) + `StandardScaler`** sobre as `18` `SELECTED_FEATURES`, preenchendo nulos de `score_fluxo_motorizado` com `0.0` e ponderando o déficit pela demanda real em `nomear_perfis()` (0 alertas na auditoria do `train_mlflow.py`).
- 🔜 **Reexecutar `train_mlflow.py` e `predict.py` sobre a Clusterização v2** para atualizar o modelo `poa_ciclovias_clusters_rf` e exportar o `mapa_prioridade_poa.geojson` v2 definitivo para `web/public/data/`.
- ✅ **Testes automatizados (`tests/test_ml.py`):** ativos no CI validando anti-leakage, pré-processamento sem nulos, guarda anti-bug rural nos clusters, scoring e contrato do GeoJSON final (`3.166` zonas, `41` `Inviável - Relevo`, `876` `Sem Malha Viária`).

---

## 6. Histórico de Iterações e Melhorias (v1 → v2)

Registro objetivo dos resultados medidos em cada ciclo e dos ajustes retroalimentados entre **Dupla 2 (ML)** e **Dupla 1 (Dados)**.

### Iteração v1 — Baseline Validado (Concluída)

| Etapa | Script / Entrega | Resultados Medidos | Conclusão |
| :--- | :--- | :--- | :--- |
| **Dataset Gold v1** | `src/pipeline/aggregate_pillars.py` → `data/4_gold/dataset_zonas_poa.gpkg` | `3.166` zonas (`2.249` `viavel_ml`), `42` colunas, `100%` dos `1.549` acidentes (`1.640` gravidade), `99,99%` da população (`1.329.874` hab) | Base espacial consistente; `10/10` testes de contrato verdes. |
| **Assertividade Externa (MLflow Exp. 2)** | `src/ml/eval_assertividade.py` (`02_assertividade_externa_risco`, MLflow `2.22.5`) | `RandomForestClassifier`: **`ROC-AUC = 0,8948 ± 0,0152`**, **`PR-AUC = 0,5819`** (`4,2×` acaso), **`Recall @ Top 20% = 66,8%`** (em bairros inéditos) vs. `GradientBoosting` (`0,8860`), `LogisticRegression` (`0,8854`) e `RandomForestRegressor` (`R² = 0,4469`, `Spearman = 0,5957`) | **Classificação com `RandomForestClassifier`** confirmada como motor vencedor; **todos os 6 pilares** apareceram no Top 12 de *Feature Importance*; `181` zonas de risco latente identificadas. Modelo registrado como `poa_ciclovias_risco_rf v1`. |
| **Clusterização v1 (MLflow Exp. 1)** | `src/ml/clustering.py` → `data/4_gold/zonas_clusterizadas.csv` | `K-Means (k=4)`: `Silhouette = 0,176`, `448` hotspots KDE/DBSCAN. Separou bem **Cluster `0` (`Alto Risco Viário`, `697` zonas, `84%` da gravidade)** e **Cluster `3` (`Crítica: Alta Vulnerabilidade + Déficit`, `341` zonas, `1.091` hab/hex, `31,9%` FCU)** | Perfis críticos fiéis à geografia real de Porto Alegre, mas revelou **4 gargalos** claros para a v2. |

### Gargalos Identificados na v1 → Ações da Iteração v2

| # | Gargalo encontrado na v1 | Evidência concreta | Responsável | Status e Correção na v2 |
| :-: | :--- | :--- | :---: | :--- |
| 1 | **`368` `NaN` em `declividade_media_pct` dentro de `viavel_ml`** *(não eram zeros perdidos)* | `344` hexágonos só possuem vias sem `name` no OSM (`path`/`service`/`track`) e `24` têm vias ausentes no CSV (ex.: `Avenida Dique`, becos `< 80 m`). `876` outros `NaN` são áreas sem vias (`viavel_ml == False`, ex.: várzea do Sarandi e pista do Aeroporto). | **Dupla 1** | ✅ **Resolvido no Gold v2 (PR #24):** `impute_slope_idw()` em `aggregate_pillars.py` criou `declividade_media_pct_imputada` (**0 nulos** em `viavel_ml`: `1.881 original`, `328 idw` com `k=6, 1.000 m`, `40 mediana_bairro`) + `declividade_origem`, validado na `01_eda_gold.ipynb` e por testes unitários. |
| 2 | **Colinearidade / dupla contagem de pilares na clusterização** | Nos reports de `clustering.py`, apenas remover duplicatas de acidentes (`sem_acid_dup`) elevou o `Silhouette` de `0,176` para `0,211` (`k=3`) e `0,179` (`k=4`). `renda` + `pct_area_fcu` + `indice_vulnerabilidade_social` estavam triplicando o peso de vulnerabilidade. | **Dupla 1 + Dupla 2** | ✅ **Resolvido na Clusterização v2:** `src/ml/clustering.py` passou a usar exatamente as `18` `SELECTED_FEATURES` da EDA Gold v2 (idênticas ao `train_mlflow.py`), `declividade_media_pct_imputada` diretamente e `score_fluxo_motorizado` NaN → `0.0`. |
| 3 | **Rótulos invertidos entre Cluster `1` e Cluster `2`** | O **Cluster `1`** (Extremo Sul/rural: Boa Vista do Sul, Lageado, Lami — apenas `40` hab/hex e `0%` hotspots) recebeu `"Moderada"` porque a distância à ciclovia (`6,14 km`) inflou `deficit`, enquanto o **Cluster `2`** (transição urbana com `196` hab/hex) ficou como `"Baixa / Atendida"`. | **Dupla 2** (`clustering.py`) | ✅ **Resolvido na Clusterização v2:** `nomear_perfis()` agora pondera a falta de ciclovia (distância saturada em `3 km`) pelo percentil da demanda real e exige perfil urbano (`demanda > -0,3`) para rótulos prioritários e `pct_rural < 15%` / `pop_media >= 150` para `"Moderada"`. Auditoria do `train_mlflow.py --audit-only`: **0 alertas**. |
| 4 | **Recorte territorial do `Arquipélago` (`376/377` hexágonos com `extensao_viaria_metros = 0`)** | Extração do grafo ciclável OSM (`limpo_06`/`limpo_07`) excluiu a ponte da BR-290/Freeway e desconectou as ilhas (`6.414` moradores). | **Documentação** | ✅ **Fechado:** mantido como recorte metodológico oficial (inexistência de travessia cicloviária pela ponte da Freeway), registrado para transparência na banca. |

### Comparativo da Clusterização: v1 vs. v2 (Experimento 1 — `01_clusterizacao_pilares`)

Na rodada v2 (`v2_18features`, `18` features oficiais + `log1p` + `StandardScaler`), comparamos `K-Means` (`k=3..6`), `GMM` (`k=3..6`) e `HDBSCAN` no MLflow:

- **Algoritmo vencedor — `K-Means`:** superou `GMM` em todas as 3 métricas em todos os `k` (`Silhouette 0,150–0,188` vs. `0,080–0,130`; `Davies-Bouldin 1,710–1,889` vs. `2,234–2,840`). O `HDBSCAN` foi descartado por classificar **`67,2%` das zonas como ruído (`-1`)**, inviabilizando o uso pelo Random Forest na Etapa 2.
- **Escolha de `k=5` sobre `k=4`:** embora `k=4` tenha métricas internas ligeiramente superiores (`Silhouette = 0,172`, `Davies-Bouldin = 1,710` vs. `0,150` e `1,889` em `k=5`), no recorte urbano o `k=4` agrupou **`67,1%` das zonas viáveis (`1.508` zonas)** nos clusters prioritários — reduzindo a separação a quase "Urbano vs. Extremo Sul rural". Já o **`K-Means k=5`** isolou com nitidez a periferia urbana densa e vulnerável (`419` zonas, `1.116` hab/hex) da periferia urbana de transição (`621` zonas, `195` hab/hex), mantendo **`45,4%`** das zonas como prioritárias (`1.022` zonas) e entregando os 4 níveis urbanos coerentes para o Random Forest:

| `cluster_id` (v2) | `perfil_zona` (v2) | Zonas | % Rural | Pop. média | Gravidade média | Vuln. média | Dist. ciclovia | Decliv. IDW | Principais bairros |
| :-: | :--- | :-: | :-: | :-: | :-: | :-: | :-: | :-: | :--- |
| **`1`** | **Crítica: Alta Vulnerabilidade + Déficit** | `419` | `0%` | `1.116` | `0,76` | `0,39` | `1,30 km` | `3,30%` | Lomba do Pinheiro, Restinga, Mário Quintana |
| **`2`** | **Alto Risco Viário** | `603` | `0%` | `1.127` | `2,06` | `0,11` | `0,52 km` | `2,90%` | Partenon, Sarandi, Petrópolis |
| `0` | Moderada | `621` | `0%` | `195` | `0,04` | `0,36` | `1,60 km` | `3,42%` | Lomba do Pinheiro, Restinga, Agronomia |
| `3` | Baixa / Baixa Demanda | `234` | `25,2%` | `62` | `0,17` | `0,39` | `5,25 km` | `1,44%` | Lami, Extrema, Lageado |
| `4` | Baixa / Atendida | `372` | `34,4%` | `37` | `0,03` | `0,42` | `6,27 km` | `1,56%` | Lageado, Boa Vista do Sul, Lami |

### Próximo Marco (Fechamento v2)
- Com o **Gold v2**, a **EDA v2** e a **Clusterização v2 (`K-Means k=5`)** concluídos:
  1. Reexecutar `src/ml/eval_assertividade.py` sobre o Gold v2 (`declividade_media_pct_imputada` + features sem redundância) para comparar **v1 vs. v2** no MLflow.
  2. ✅ `nomear_perfis()` corrigido e `data/4_gold/zonas_clusterizadas.csv` **v2** gerado com `18` `SELECTED_FEATURES` e `0` alertas de auditoria.
  3. Reexecutar `src/ml/train_mlflow.py` (`03_rf_explicativo_clusters`) e `src/ml/predict.py` sobre a Clusterização v2 para exportar o **`mapa_prioridade_poa.geojson`** definitivo para `web/public/data/`.
