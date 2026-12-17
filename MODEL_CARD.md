# Model Card — Priorização de Ciclovias Alimentadoras em Porto Alegre (Challenge 01 | RIA)

> **Projeto:** Sistema de priorização territorial de ciclovias alimentadoras em Porto Alegre (RS) — Grupo 5
> **Versão do modelo:** `v2` (`K-Means k=5` + `RandomForestClassifier` explicativo + `SHAP TreeExplainer`)
> **Rastreamento de experimentos:** MLflow (`sqlite:///mlflow.db`) — modelos registrados `poa_ciclovias_risco_rf` e `poa_ciclovias_clusters_rf`

---

## 1. Para que o modelo foi desenvolvido

Apoiar o planejamento urbano sustentável e a priorização técnica de **novas ciclovias alimentadoras em Porto Alegre (RS)**, oferecendo a gestores públicos (SMMU/EPTC), urbanistas e sociedade civil um ranking auditável e explicável por território.

Fundamentado na **Lei Complementar nº 951/2022** (Plano de Mobilidade Urbana de Porto Alegre), o sistema integra **6 pilares urbanos** para responder de forma equilibrada ao **Tripé da Sustentabilidade**:
- **Ambiental:** prioriza ciclovias alimentadoras ("solução de última milha") conectadas às paradas e terminais de transporte público para estimular a troca de viagens curtas de carro pela bicicleta e reduzir emissões de CO₂, respeitando morros íngremes (`> 8%`) e integrando áreas verdes.
- **Social:** incorpora vulnerabilidade social (renda mediana e Favelas e Comunidades Urbanas — FCUs), acesso a escolas, saúde SUS, assistência social e segurança viária para evitar que investimentos fiquem concentrados apenas no Centro/bairros de maior renda, entregando justificativas abertas via **SHAP** (sem "caixa-preta").
- **Econômico:** otimiza o orçamento público finito ao focar onde a demanda, o déficit e o risco real são maiores (evitando obras em áreas rurais desabitadas ou morros inviáveis), além de integrar densidade comercial e polos geradores locais.

O sistema classifica as zonas terrestres da cidade em perfis urbanos homogêneos, atribui um **`score_prioridade` contínuo (`0` a `100`)** e gera **os 3 principais motivos em português (`principais_motivos`) por hexágono**.

---

## 2. Quais dados foram utilizados

Foram integradas exclusivamente **bases públicas oficiais e georreferenciadas** em uma malha hexagonal terrestre regular de **`3.166` zonas (`R = 250 m`, área cheia `0,16238 km²`, `EPSG:31982`, `0,0 km²` sobre o Guaíba)**, cobrindo `476,68 km²` e `94/94` bairros.

Desse total, **`2.249` zonas viáveis (`viavel_ml == True`)** entram na modelagem (`876` zonas sem malha viária e `41` zonas com declividade medida `> 8%` ficam fora do treino e retornam ao mapa final com `score_prioridade = 0.0` e rótulo explícito):

| Pilar (LC nº 951/2022) | Fontes Oficiais | Dados Consolidados e Tratamentos Aplicados |
| :--- | :--- | :--- |
| **1. Segurança Viária** | DataPOA / EPTC + OpenStreetMap (`OSMnx`) | `1.549` sinistros com ciclistas georreferenciados (`95,2%` de cobertura; `1.500` feridos, `28` fatais, `1.640` pts de gravidade), `88.347` trechos viários, `28.424` cruzamentos únicos (grau `>= 3`), velocidades OSM complementadas pelo Art. 61 do CTB (`70,2%` imputados) e proxy hierárquico de fluxo motorizado (`1–4`). |
| **2. Acesso e Inclusão Social** | IBGE Censo 2022, CNES (SUS), INEP (Escolas), Assistência Social | `2.730` setores censitários limpos (`dissolve` contra duplicação de polígonos; sigilo `"X"` → `NaN`; interpolação areal preservando `1.329.874` hab / `99,99%`), `indice_vulnerabilidade_social` (renda + FCU), `pct_idosos` mantido separado da renda, `183` unidades SUS ativas, `808` escolas georreferenciadas (`n_esc_pub_2km`) e `35` equipamentos CRAS/CREAS/Centro POP. |
| **3. Integração Modal** | EPTC | `5.845` paradas de transporte público alocadas, incluindo `219` terminais (`TB`/`TC`/`TN`). |
| **4. Relevo e Meio Ambiente** | Base de inclinação por logradouro + SMAMUS / DataPOA | Declividade por rua (`4.835` vias) com imputação espacial **IDW** (`k=6`, `1.000 m`, `EPSG:31982`) em `328` zonas + mediana do bairro em `40` zonas (`declividade_media_pct_imputada`, `0` nulos em `viavel_ml`, preservando `inviavel_relevo > 8%` apenas nas medições reais) e `1.674` polígonos de áreas verdes dissolvidos (`unary_union`). |
| **5. Polos Geradores e Comércio** | POIs classificados + Tabela comercial por bairro | `1.858` polos geradores (`808` escolas + `183` saúde SUS + `35` assistência + `832` lazer/comércio sem duplicação) e densidade comercial em `94/94` bairros (`comercios_por_km2_bairro`). |
| **6. Conectividade Cicloviária** | OpenStreetMap / ObservaMOB | `63,5 km` de ciclovias existentes (`396` trechos) recortados por hexágono (`km_ciclovias_existentes`) + distância euclidiana contínua até a ciclovia mais próxima (`distancia_ciclovia_km`). |

A documentação completa das `44` colunas do Dataset Gold v2 e `7` colunas de ML está em [`docs/schema_dataset.md`](docs/schema_dataset.md).

---

## 3. Como foi treinado e avaliado

A seleção de features na EDA Gold v2 (`notebooks/ml_experiments/01_eda_gold.ipynb`) reduziu a matriz de `27` para **`18` variáveis ortogonais (`SELECTED_FEATURES`, `|Spearman ρ| <= 0,82`)**, eliminando dupla/tripla contagem de pilares. Todo o pré-processamento (`log1p` nas variáveis de cauda longa + `SimpleImputer` + `StandardScaler`) é executado **estritamente dentro do `Pipeline` do scikit-learn**, evitando vazamento entre folds.

A modelagem é estruturada em **3 experimentos complementares rastreados no MLflow**:

1. **Experimento 1 — Clusterização dos 6 Pilares (`01_clusterizacao_pilares`, `src/ml/clustering.py`):**
   - Comparou `K-Means` (`k=3..6`), `GMM` (`k=3..6`) e `HDBSCAN` sobre as `18` features (`log1p` em `13` colunas assimétricas + `StandardScaler` + clip em `[-3, 3]`), além de `KDE/DBSCAN` para focos históricos de sinistros (`is_hotspot_acidentes`).
   - Selecionou **`K-Means (k=5)`** combinando métricas internas (`Silhouette`, `Davies-Bouldin`, `Calinski-Harabasz`, `% ruído`) e auditoria demográfica/geográfica por bairros (`HDBSCAN` foi descartado por marcar `67,2%` da cidade como ruído; `GMM` perdeu em todas as métricas; `k=5` superou `k=4` ao isolar o Extremo Sul rural e separar nitidamente periferia urbana crítica de áreas moderadas).
   - Em `nomear_perfis()`, o déficit cicloviário é ponderado pela demanda real, garantindo que áreas rurais desabitadas não recebam rótulos prioritários.
2. **Experimento 2 — Validação Externa de Assertividade sem *Data Leakage* (`02_assertividade_externa_risco`, `src/ml/eval_assertividade.py`):**
   - Comparou `RandomForestClassifier`, `GradientBoostingClassifier`, `LogisticRegression` e `RandomForestRegressor` prevendo sinistros reais graves da EPTC (`indice_gravidade_total >= 2`, taxa base `13,9%`) **removendo 100% das colunas de acidentes de `X`** (garantido por teste automatizado).
   - Avaliado via validação espacial **`StratifiedGroupKFold(5)` agrupada por `bairro_referencia`**, testando generalização em bairros inteiros inéditos.
3. **Experimento 3 — Modelo Supervisionado Explicativo e Ranking (`03_rf_explicativo_clusters`, `src/ml/train_mlflow.py` + `src/ml/predict.py`):**
   - `RandomForestClassifier` (`300` árvores) com grid de `12` combinações (`max_depth ∈ {6, 10, 14}`, `min_samples_leaf ∈ {3, 8}`, `class_weight ∈ {None, 'balanced'}`) avaliado via **`StratifiedKFold(5)`** sobre `y = cluster_id`.
   - Gera probabilidades calibradas dos clusters prioritários `[1, 2]`, explicabilidade global e local com **`shap.TreeExplainer`**, e compõe `score_prioridade` (`0–100`) combinando **`55%` probabilidade RF + `25%` risco viário real normalizado + `20%` déficit cicloviário ponderado pela densidade populacional** (distância saturada em `2,0 km`).

---

## 4. Qual é o seu desempenho

### Experimento 1 — Clusterização v2 (`K-Means k=5`, `18` features, `2.249` zonas viáveis)
- **Métricas internas:** `Silhouette = 0,1504` | `Davies-Bouldin = 1,8890` | `Calinski-Harabasz = 489,55` | **`0,0%` ruído**
- **Auditoria demográfica/rural:** **`0` alertas** (Cluster `1: Crítica — Alta Vulnerabilidade + Déficit`: `419` zonas, `0%` rural, `1.116` hab/hex; Cluster `2: Alto Risco Viário`: `603` zonas, `0%` rural, `1.127` hab/hex; Cluster `0: Moderada`: `621` zonas, `0%` rural, `195` hab/hex; Clusters `3` e `4`: Extremo Sul / baixa demanda com `37–62` hab/hex).

### Experimento 2 — Validação Externa sem *Data Leakage* (bairros inéditos, sem colunas de acidentes em `X`)
| Modelo | Tarefa | Métrica Principal | Outros Resultados |
| :--- | :--- | :--- | :--- |
| **`RandomForestClassifier`** *(Vencedor)* | Classificação | **`ROC-AUC = 0,8948 ± 0,0151`** | **`PR-AUC = 0,5807`** (`4,2×` acima da taxa base `0,139`), **`Recall@Top20% = 66,5%`** (`0,6645`), `F1 = 0,5530` |
| `GradientBoostingClassifier` | Classificação | `ROC-AUC = 0,8867 ± 0,0170` | `PR-AUC = 0,5652`, `Recall@Top20% = 65,8%` |
| `LogisticRegression` | Classificação | `ROC-AUC = 0,8854 ± 0,0164` | `PR-AUC = 0,5403`, `Recall@Top20% = 64,2%` |
| `RandomForestRegressor` | Regressão (`log1p`) | `R² = 0,4467` | `Spearman = 0,5956`, `RMSE = 0,4318` *(descartado por excesso de zeros)* |

### Experimento 3 — Modelo Explicativo (`rf_d14_leaf3_cw-none`, `k=5`) e Evolução v1 → v2
| Versão | Clusters / Features | `F1-macro` | `Balanced Accuracy` | `ROC-AUC OvR` | `Log-loss` | `overfit_gap` | Alertas Rurais |
| :--- | :---: | :---: | :---: | :---: | :---: | :---: | :---: |
| **v1** | `k=4` (22 features no cluster) | `0,9171` | `0,9132` | `0,9902` | — | `0,0651` | `1` aviso |
| **v2 (Final)** | **`k=5` (18 features ortogonais)** | **`0,9238`** | **`0,9203`** | **`0,9937`** | **`0,2747`** | **`0,0682`** | **`0` alertas** |

- **Ranking final (`3.166` zonas):** `343` `Crítica` (Top 15% viáveis), `560` `Alta`, `677` `Média`, `669` `Baixa`, `876` `Sem Malha Viária` (`0.0`) e `41` `Inviável - Relevo` (`0.0`). Top 5 100% urbano equilibrando periferia e eixos centrais (`Santa Rosa de Lima`, `Cristo Redentor`, `Ipanema`, `Independência`).
- **Garantia de qualidade contínua:** **`32` testes automatizados** (`27` executados no CI após `git pull` + `5` testes geométricos de malha em `tests/test_grid.py`) e linter `ruff` sem erros.

---

## 5. Quais são suas limitações, vieses e riscos

- **Granularidade hexagonal (não define rua exata nem rotas contínuas em grafos):** o sistema realiza **triagem espacial em células de `250 m`**, não recomenda em qual rua específica construir ou pintar a ciclovia. Essa decisão reflete duas limitações reais: (1) ausência de base pública aberta com a **largura das pistas** (necessária para garantir viabilidade física sem suprimir passeios ou faixas críticas) e (2) escopo de prazo do Challenge para modelagem de otimização de corredores em grafos (prevista para uma futura v3).
- **Subnotificação de sinistros (viés histórico):** registros da EPTC capturam apenas sinistros notificados; regiões onde a população hoje evita pedalar por insegurança extrema podem apresentar `0` ocorrências ("demanda reprimida"). Mitigação parcial: combinação com outros 5 pilares (vulnerabilidade, escolas, transporte público, fluxo e déficit) e identificação de zonas de risco latente no Experimento 2.
- **Ausência de demanda ciclista direta (Pilar 7):** dados brutos do *Strava Metro* são restritos a governos/prefeituras (sem API aberta), e não há Pesquisa Origem-Destino recente nem registros georreferenciados do serviço 156 integrados ao dataset.
- **Variáveis indisponíveis em bases abertas:** custo de obra por trecho, largura/conservação de calçadas, pavimentação, iluminação pública por logradouro e contagem agregada de pessoas com deficiência (PcD) por setor no Censo IBGE 2022 não estão disponíveis em fontes abertas utilizáveis.
- **Recorte territorial do Arquipélago:** `376/377` hexágonos das ilhas ficaram marcados como `Sem Malha Viária` (`6.414` moradores) porque a extração ciclável OSM não possui travessia cicloviária conectada pela ponte da BR-290/Freeway — mantido como recorte metodológico oficial.
- **Proxies, defasagem cadastral e estaticidade:** velocidades em `70,2%` dos trechos OSM são imputadas pela norma do Art. 61 do CTB; volume de tráfego é aproximado pela hierarquia viária (`highway`); a malha cicloviária vetorial OSM soma `63,5 km` mapeados (frente aos `95,33 km` institucionais divulgados em diferentes tipologias); `33` escolas públicas sem coordenadas GPS e `78` sinistros sem esquina exata ficaram fora da camada espacial; os dados formam uma fotografia estática (sem série temporal).
- **Risco de interpretação indevida:** `score_prioridade` representa prioridade relativa para triagem estratégica territorial e **não substitui** projeto executivo de engenharia viária, levantamento topográfico em campo ou consulta pública.

---

## 6. Quais cuidados foram considerados em relação à ética, privacidade e LGPD

- **Conformidade com a LGPD (zero dados pessoais identificáveis):** todas as fontes são públicas, oficiais e agregadas/anonimizadas (IBGE por setor censitário, estatísticas sem identificação pessoal da EPTC, cadastros institucionais CNES/INEP/OSM). Nenhum dado individual de cidadãos, CPF, placa ou trajeto de celular é coletado ou processado.
- **Respeito rigoroso ao sigilo estatístico oficial:** células mascaradas com `"X"` pelo IBGE (para impedir reidentificação em setores com poucos moradores) foram convertidas para `NaN` — nunca imputadas com zero nem inferidas individualmente.
- **Equidade territorial e mitigação de viés algorítmico:**
  - Inclusão explícita de `indice_vulnerabilidade_social` (renda mediana + FCUs) para impedir que o investimento fique concentrado apenas em regiões centrais de maior renda (onde há mais comércio e mais registros de sinistros).
  - Separação explícita de `pct_idosos` do índice de vulnerabilidade social (em Porto Alegre, maior percentual de idosos correlaciona com bairros de renda mais alta).
  - **Guarda automatizada anti-rural** em `src/ml/train_mlflow.py` e `tests/test_ml.py` para impedir desperdício de recurso público em áreas rurais desabitadas.
  - **Explicabilidade aberta (SHAP):** todo hexágono exibe na plataforma web os 3 fatores reais que mais pesaram em sua pontuação, permitindo auditoria social e transparência em audiências públicas.

---

## 7. Em quais situações o modelo pode ou não ser utilizado

### Pode ser utilizado para
- Triagem técnica inicial e priorização estratégica de bairros e corredores candidatos a novas ciclovias alimentadoras em Porto Alegre;
- Apoio a audiências públicas, orçamento participativo e transparência de critérios na revisão do PDCI (LC nº 626/2009) e PMU (LC nº 951/2022);
- Identificação de zonas de risco viário latente e lacunas de acesso cicloviário a escolas públicas, unidades SUS e paradas/terminais de transporte coletivo.

### NÃO deve ser utilizado para
- Aprovação direta de obras viárias sem vistoria em campo, levantamento topográfico detalhado, medição de largura de pista, estudo orçamentário e participação comunitária;
- Decisões individuais sobre pessoas, seguros, crédito ou precificação imobiliária;
- Extrapolação direta para outros municípios sem reprocessar malha, bases locais e recalibrar perfis urbanos (por exemplo, a relação espacial entre idosos e renda é específica de Porto Alegre);
- Decisões em tempo real ou avaliação de trechos isolados menores que a célula hexagonal (`250 m`).
