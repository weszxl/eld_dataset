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
   - **KDE / DBSCAN** sobre os centroides ponderados por `qtd_acidentes_ciclistas` (aproximação autônoma que não depende de `data/3_done/limpo_03`) → identifica os focos históricos reais (`is_hotspot_acidentes` e `kde_acidentes`).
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

O tracking local no MLflow usa SQLite (`mlflow.set_tracking_uri("sqlite:///mlflow.db")`) e é dividido em **3 experimentos separados**, cada um validando uma camada distinta do pipeline:

| Experimento MLflow | O que testa | Validação | Métricas Logadas | Artefatos Logados |
| :--- | :--- | :--- | :--- | :--- |
| **`01_clusterizacao_pilares`** | `K-Means` (`k=3..6`), `GMM`, `HDBSCAN` × `StandardScaler`/`RobustScaler` | Qualidade interna dos clusters | `silhouette_score`, `davies_bouldin_score`, `calinski_harabasz_score`, `n_clusters`, `min_cluster_size` | Gráfico do cotovelo, perfil médio (heatmap dos centroides por pilar), mapa de clusters |
| **`02_assertividade_externa_risco`** | `RandomForest` vs. `GradientBoosting` vs. `LogisticRegression` prevendo **`is_hotspot_acidentes`** (Classificação) ou **`log1p(indice_gravidade_total)`** (Regressão) **SEM colunas de acidentes em `X`** | **`GroupKFold(n_splits=5)` agrupado por `bairro_referencia`** *(validação espacial real!)* | Classificação: `roc_auc`, `pr_auc`, `f1`, `recall`, `precision` · Regressão: `rmse`, `mae`, `r2`, `spearman` | Curva ROC/PR, Matriz de Confusão, Feature Importance, modelo salvo |
| **`03_rf_explicativo_clusters`** | `RandomForestClassifier` (tuning de `n_estimators`, `max_depth`, `min_samples_leaf`, `class_weight='balanced'`) com **`y = cluster_id`** | `StratifiedKFold(n_splits=5)` | `f1_macro`, `balanced_accuracy`, `roc_auc_ovr` | Matriz de Confusão, gráfico `Feature Importance` / SHAP summary, modelo final registrado |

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
## 5. Decisões Fechadas (v2)

- ✅ **Fechada na `01_eda_gold.ipynb` (PR `#24`):** manter `indice_vulnerabilidade_social` (removendo `renda_mediana_resp` e `pct_area_fcu` da matriz supervisionada para evitar peso triplicado) e usar `declividade_media_pct_imputada` (Gold v2).
- ✅ **Fechada no PR `#29` (`train_mlflow.py`, `predict.py`, `tests/test_ml.py`):** fórmula de `score_prioridade` validada (`55%` RF + `25%` risco viário + `20%` déficit ponderado por densidade com saturação em `2 km`), guarda anti-rural ativa, motivos SHAP contextuais e suíte expandida (`32` testes automatizados — `27` no CI + `5` em `test_grid.py` — cobrindo o GeoJSON final `mapa_prioridade_poa.geojson` e o catálogo de clusters Web).
- ✅ **Fechada na Clusterização v2 (`src/ml/clustering.py` — PR `#34`):** adotado **`K-Means (k=5)` + `log1p` (13 colunas assimétricas) + `StandardScaler`** sobre as `18` `SELECTED_FEATURES`, preenchendo nulos de `score_fluxo_motorizado` com `0.0` e corrigindo `nomear_perfis()` com déficit ponderado pela demanda real (**0 alertas** na auditoria do `train_mlflow.py --audit-only`), atualizando `data/4_gold/zonas_clusterizadas.csv`.
- ✅ **Fechada na sincronização final v2 (`feat/sync-ml-web-v2`):** `train_mlflow.py` (`f1_macro = 0,9238`, `roc_auc_ovr = 0,9937`) e `predict.py` reexecutados sobre a clusterização v2 (`k=5`), atualizando `mapa_prioridade_poa.geojson` (em `data/4_gold/` e `web/public/data/`) e conectando `web/regioes.html` ao `zonas_clusterizadas.csv` oficial.

---

## 6. Histórico de Iterações, Auditoria Técnica e Melhorias (v1 → v2)

Registro objetivo dos resultados medidos em cada ciclo, dos problemas identificados na auditoria dos dados/modelos e das mitigações já aplicadas ou pendentes entre **Dupla 1 (Dados)**, **Dupla 2 (ML)** e **Dupla 3 (Web)**.

### Iteração v1 — Baseline Validado (Concluída)

| Etapa | Script / Entrega | Resultados Medidos | Conclusão |
| :--- | :--- | :--- | :--- |
| **Dataset Gold v1** | `src/pipeline/aggregate_pillars.py` → `data/4_gold/dataset_zonas_poa.gpkg` | `3.166` zonas (`2.249` `viavel_ml`), `42` colunas, `100%` dos `1.549` acidentes (`1.640` gravidade), `99,99%` da população (`1.329.874` hab) | Base espacial consistente; `10/10` testes de contrato verdes. |
| **Assertividade Externa (MLflow Exp. 2)** | `src/ml/eval_assertividade.py` (`02_assertividade_externa_risco`, MLflow `2.22.5`) | `RandomForestClassifier` (Gold v2 com IDW): **`ROC-AUC = 0,8948 ± 0,0151`**, **`PR-AUC = 0,5807`** (`4,2×` acaso), **`Recall @ Top 20% = 66,5%`** (em bairros inéditos) vs. `GradientBoosting` (`0,8867`), `LogisticRegression` (`0,8854`) e `RandomForestRegressor` (`R² = 0,4467`, `Spearman = 0,5956`) | **Classificação com `RandomForestClassifier`** confirmada como motor vencedor; **todos os 6 pilares** apareceram no Top 12 de *Feature Importance*; zonas de risco latente identificadas. Modelo registrado como `poa_ciclovias_risco_rf v1`. |
| **Clusterização v1 (MLflow Exp. 1)** | `src/ml/clustering.py` → `data/4_gold/zonas_clusterizadas.csv` | `K-Means (k=4)`: `Silhouette = 0,176`, `448` hotspots KDE/DBSCAN. Separou bem **Cluster `0` (`Alto Risco Viário`, `697` zonas, `84%` da gravidade)** e **Cluster `3` (`Crítica: Alta Vulnerabilidade + Déficit`, `341` zonas, `1.091` hab/hex, `31,9%` FCU)** | Perfis críticos fiéis à geografia real de Porto Alegre, mas revelou **4 gargalos** claros para a v2. |

### Gargalos Identificados na v1 → Status na Iteração v2

| # | Gargalo encontrado na v1 | Evidência concreta | Responsável | Status atual (pós-Clusterização v2) |
| :-: | :--- | :--- | :---: | :--- |
| 1 | **`368` `NaN` em `declividade_media_pct` dentro de `viavel_ml`** *(não eram zeros perdidos)* | `344` hexágonos só possuem vias sem `name` no OSM (`path`/`service`/`track`) e `24` têm vias ausentes no CSV (ex.: `Avenida Dique`, becos `< 80 m`). `876` outros `NaN` são áreas sem vias (`viavel_ml == False`, ex.: várzea do Sarandi e pista do Aeroporto). | **Dupla 1** | ✅ **Resolvido no Gold v2 (PR `#24`):** `impute_slope_idw()` em `aggregate_pillars.py` criou `declividade_media_pct_imputada` (**0 nulos** em `viavel_ml`: `1.881 original`, `328 idw` com `k=6, 1.000 m`, `40 mediana_bairro`) + `declividade_origem`, adotada diretamente em `clustering.py`, `eval_assertividade.py` e `train_mlflow.py`. |
| 2 | **Colinearidade / dupla contagem de pilares na modelagem** | Na v1, `qtd_acidentes`/`indice_gravidade` e `renda`/`pct_area_fcu`/`indice_vulnerabilidade_social` repetiam os mesmos eixos. | **Dupla 1 + Dupla 2** | ✅ **Resolvido na Clusterização v2 e no RF (`train_mlflow.py`):** lista ortogonal (`27 → 18` `SELECTED_FEATURES`, max `\|ρ\| = 0,82` via Spearman) aplicada em ambos os scripts, com `score_fluxo_motorizado` NaN → `0.0` e `declividade_media_pct_imputada` direta. |
| 3 | **Bug lógico de demanda em `nomear_perfis()` (`clustering.py`)** | A docstring prometia `deficit` *"em lugar com demanda"*, mas o código omitia `_demanda` no cálculo de `_deficit` e na escolha do rótulo `"Crítica"`, inflando áreas rurais vazias do Extremo Sul. | **Dupla 2** (`clustering.py`) | ✅ **Resolvido na Clusterização v2:** `nomear_perfis()` agora pondera a falta de ciclovia (distância saturada em `3 km`) pelo percentil da demanda real, exige demanda urbana (`demanda > -0,3`) para rótulos prioritários e separa clusters rurais/baixa ocupação (`pct_rural >= 15%` ou `pop_media < 150`) de bairros urbanos de transição (`"Moderada"`). Auditoria do `train_mlflow.py --audit-only`: **0 alertas**. |
| 4 | **Recorte territorial do `Arquipélago` (`376/377` hexágonos com `extensao_viaria_metros = 0`)** | Extração do grafo ciclável OSM (`limpo_06`/`limpo_07`) excluiu a ponte da BR-290/Freeway e desconectou as ilhas (`6.414` moradores). | **Documentação** | ✅ **Fechado:** mantido como recorte metodológico oficial (inexistência de travessia cicloviária pela ponte da Freeway). |

### Comparativo e Resultados da Clusterização v2 (Experimento 1 — `01_clusterizacao_pilares`)

Na rodada v2 (`v2_18features`, `18` `SELECTED_FEATURES` + `log1p` + `StandardScaler`), comparamos `K-Means` (`k=3..6`), `GMM` (`k=3..6`) e `HDBSCAN` no MLflow:

- **Algoritmo vencedor — `K-Means`:** superou `GMM` em todas as 3 métricas em todos os `k` (`Silhouette 0,150–0,188` vs. `0,080–0,130`; `Davies-Bouldin 1,710–1,889` vs. `2,234–2,840`). O `HDBSCAN` foi descartado por classificar **`67,2%` das zonas como ruído (`-1`)**, inviabilizando o uso pelo Random Forest na Etapa 2.
- **Escolha de `K-Means k=5` sobre `k=4` (resolvendo o Achado 2 abaixo):** embora `k=4` tenha métricas internas ligeiramente superiores (`Silhouette = 0,172`, `Davies-Bouldin = 1,710` vs. `0,150` e `1,889` em `k=5`), com `k=4` dois dos quatro clusters foram gastos subdividindo o Extremo Sul rural, jogando **`67,1%` das zonas viáveis (`1.508` zonas)** nos clusters prioritários. Já o **`K-Means k=5`** isolou com precisão a periferia urbana densa e vulnerável (`419` zonas, `1.116` hab/hex) da periferia urbana de transição (`621` zonas, `195` hab/hex), mantendo **`45,4%`** das zonas como prioritárias (`1.022` zonas) e gerando os 4 níveis urbanos coerentes com Porto Alegre:

| `cluster_id` (v2) | `perfil_zona` (v2) | Zonas | % Rural | Pop. média | Gravidade média | Vuln. média | Dist. ciclovia | Decliv. IDW | Principais bairros |
| :-: | :--- | :-: | :-: | :-: | :-: | :-: | :-: | :-: | :--- |
| **`1`** | **Crítica: Alta Vulnerabilidade + Déficit** | `419` | `0%` | `1.116` | `0,76` | `0,39` | `1,30 km` | `3,30%` | Lomba do Pinheiro, Restinga, Mário Quintana |
| **`2`** | **Alto Risco Viário** | `603` | `0%` | `1.127` | `2,06` | `0,11` | `0,52 km` | `2,90%` | Partenon, Sarandi, Petrópolis |
| `0` | Moderada | `621` | `0%` | `195` | `0,04` | `0,36` | `1,60 km` | `3,42%` | Lomba do Pinheiro, Restinga, Agronomia |
| `3` | Baixa / Baixa Demanda | `234` | `25,2%` | `62` | `0,17` | `0,39` | `5,25 km` | `1,44%` | Lami, Extrema, Lageado |
| `4` | Baixa / Atendida | `372` | `34,4%` | `37` | `0,03` | `0,42` | `6,27 km` | `1,56%` | Lageado, Boa Vista do Sul, Lami |

### Auditoria Técnica dos PRs `#28`, `#29` e `#30` (Achados Documentados)

#### Achado 1 — Por que a omissão de `demanda` em `nomear_perfis()` contradizia o objetivo do projeto *(corrigido na v2)*
Em `src/ml/clustering.py` v1, a variável `_demanda` combinava **densidade populacional + paradas de transporte público + polos geradores (escolas, saúde SUS, assistência e comércio)** — traduzindo a diretriz de **ciclovia alimentadora ligando moradias a escolas, UBS e transporte**. Porém, como `_deficit` considerava apenas distância à ciclovia (`distancia_ciclovia_km`) e o rótulo `"Crítica"` usava `vulnerabilidade + deficit` sem ponderar por `_demanda`, áreas rurais vazias a `> 5 km` da rede cicloviária venciam o rótulo de prioridade máxima.

Evidência direta medida antes da correção na tentativa `reports/clusterizacao/v2idw_sem_redundancia_zonas.csv` (PR `#28`):

| Média por hexágono | Cluster `1` — Extremo Sul Rural *(rotulado `"Crítica"` na v1)* | Cluster `2` — Periferia Urbana *(rotulado `"Baixa / Atendida"` na v1)* |
| :--- | :---: | :---: |
| **Principais bairros** | Lageado, Boa Vista do Sul, Lami, Extrema | Lomba do Pinheiro, Restinga, Vila Nova, Agronomia |
| **Zonas / População total** | `457` zonas · `19.258` hab (`42` hab/hex) | `759` zonas · `343.690` hab (`453` hab/hex — `11×` maior) |
| **Paradas de ônibus / hex** | `0,19` | `1,34` (`7×` maior) |
| **Polos geradores / hex** *(escolas, UBS, CRAS, comércio)* | `0,01` *(1 a cada 100 hexágonos)* | `0,32` (`32×` maior) |
| **Escolas públicas em raio ciclável (`2 km`)** | `1,1` escola | `8,2` escolas (`7,5×` maior) |
| **Distância média até UBS / Escola pública** | `2,6 km` / `2,3 km` | `894 m` / `758 m` *(distância ciclável)* |
| **Sinistros com ciclistas (total no cluster)** | `4` | `105` (`26×` maior) |
| **Distância média até ciclovia existente** | `5,45 km` | `1,57 km` |

> **Resolução na v2:** com a ponderação de `_deficit` pelo percentil da demanda e a trava urbana em `nomear_perfis()`, os dois clusters do Extremo Sul foram corretamente rebaixados para `"Baixa / Atendida"` e `"Baixa / Baixa Demanda"`, enquanto Restinga/Lomba do Pinheiro/Mário Quintana ocuparam `"Crítica: Alta Vulnerabilidade + Déficit"`.

#### Achado 2 — Armadilha de otimizar apenas o `Silhouette` na clusterização
A comparação entre as tentativas do PR `#28` e a rodada `v2_18features` confirmou um aprendizado metodológico importante:
- Com as `18` features ortogonais e `k=4`, o `Silhouette` ficava ligeiramente maior (`0,172–0,181`), **mas 2 dos 4 clusters eram gastos subdividindo o Extremo Sul rural**, diluindo a periferia urbana densa em um cluster único largo.
- Ao avançar para **`K-Means k=5`** na v2 oficial (`v2_final_k5`), o modelo preservou integralmente a separação entre *Alto Risco Viário* (`603` zonas), *Periferia Densa Vulnerável* (`419` zonas, `1.116` hab/hex), *Transição Urbana* (`621` zonas, `195` hab/hex) e *Extremo Sul / Rural* (`234 + 372` zonas).
- **Regra prática aplicada:** a seleção da clusterização `--oficial` v2 combinou **métricas internas (`Silhouette`/DB/CH no MLflow)** + **auditoria geográfica/demográfica por bairro**.

#### Achado 3 — Mitigações já ativas no pipeline supervisionado e Web (PR `#29`)
O PR `#29` blindou a entrega final (`data/4_gold/mapa_prioridade_poa.geojson` e `web/public/data/mapa_prioridade_poa.geojson`):
- **Guarda de auditoria (`train_mlflow.py` + `tests/test_ml.py`):** dispara `ALERTA CRÍTICO` automático se algum cluster rural de baixa população receber rótulo prioritário.
- **Scoring anti-rural (`predict.py`):** `score_prioridade` combina `55%` probabilidade do RF + `25%` risco viário real + `20%` déficit cicloviário **ponderado pela densidade populacional** (distância saturada em `2,0 km`), mantendo a zona rural de maior nota em `16,4` e garantindo um Top 10 100% urbano (`Santa Rosa de Lima`, `Cristo Redentor`, `Ipanema`, `Independência`, `Sarandi`).
- **Cobertura de testes:** testes verdes no CI e `ruff check` sem erros.

#### Achado 4 — Fechamento da v2 e padronização final
1. ✅ **Clusterização v2 oficial (`src/ml/clustering.py`, PR `#34`):** `nomear_perfis()` corrigido com `_demanda`, `K-Means k=5` validado geograficamente e `data/4_gold/zonas_clusterizadas.csv` atualizado com `--oficial` (**0 alertas** na auditoria).
2. ✅ **Treino RF + SHAP e GeoJSON final v2 (`train_mlflow.py` + `predict.py`):** reexecutados sobre `zonas_clusterizadas.csv` v2 (`k=5`, clusters prioritários `[1, 2]`), atingindo `f1_macro = 0,9238`, `balanced_accuracy = 0,9203`, `roc_auc_ovr = 0,9937` e `overfit_gap = 0,0681`, atualizando `mapa_prioridade_poa.geojson` em `data/4_gold/` e `web/public/data/`.
3. ✅ **Web 100% nos dados reais v2 (`web/`):** `index.html` consome `mapa_prioridade_poa.geojson` v2, `graficos.html` lê os dados reais do GeoJSON (PR `#31`) e `regioes.html` consome `web/public/data/zonas_clusterizadas.csv` (`2.249` zonas, `k=5`) + `region_clusters.json` com nomes oficiais dos 5 perfis (removida a pasta `web/dados-mockados/`).
4. ✅ **Padronização de arquivos auxiliares:** `notebooks/ml_experiments/ml_dataset.csv` e `notebooks/ml_experiments/pca_df.csv` padronizados com extensão `.csv` (mantidos no projeto para testes exploratórios com PCA) e `parques.py` movido para `src/coleta_legada/parques.py` com `ruff` 100% limpo.
