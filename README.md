# Priorização de Ciclovias Alimentadoras — Porto Alegre (RS)

[![CI — Testes de qualidade](https://github.com/weszxl/eld_dataset/actions/workflows/ci.yml/badge.svg)](https://github.com/weszxl/eld_dataset/actions/workflows/ci.yml)
![Python 3.12](https://img.shields.io/badge/python-3.12-blue)
![MLflow 2.x](https://img.shields.io/badge/mlflow-2.x-0194E2)
![CRS EPSG:31982 / EPSG:4326](https://img.shields.io/badge/CRS-EPSG%3A31982%20%7C%20EPSG%3A4326-2d6a4f)

Sistema de engenharia de dados geoespaciais, modelagem de Machine Learning explicável (com rastreamento no MLflow) e plataforma web interativa para ranquear áreas prioritárias à implantação de novas ciclovias alimentadoras em Porto Alegre.

---

## Problema, Sustentabilidade e Abordagem Técnica

Planejar infraestrutura cicloviária por limites de bairros introduz viés de área e mascara desigualdades intraurbanas (bairros extensos concentram contagens absolutas maiores mesmo com baixa densidade). Fundamentado na **Lei Complementar nº 951/2022** (Plano de Mobilidade Urbana de Porto Alegre), o projeto endereça o **Tripé da Sustentabilidade**:
- **Ambiental:** prioriza ciclovias alimentadoras ("última milha") integradas às `5.845` paradas e `219` terminais de ônibus para substituir viagens curtas de carro e reduzir emissões de CO₂, respeitando morros (`> 8%`) e áreas verdes (`1.674` polígonos).
- **Social:** combina vulnerabilidade social (IBGE 2022 + FCUs), escolas (`808`), saúde SUS (`183`), assistência (`35`) e segurança viária para levar infraestrutura às periferias densas com transparência via SHAP.
- **Econômico:** otimiza orçamento público finito — os Top 20% priorizados já capturam `66,5%` (~2/3) dos pontos críticos reais sem vazamento de dados, a guarda anti-rural evita obras em áreas vazias e o modelo integra densidade comercial (`94/94` bairros) e `1.858` polos geradores.

Para eliminar a distorção de área e integrar dados heterogêneos (pontos, linhas e polígonos), a solução adota:

1. **Unidade espacial uniforme:** grade hexagonal regular terrestre (`R = 250 m`, área cheia `0,16238 km²`, projeção métrica `EPSG:31982`), recortada estritamente sobre o território terrestre do município (`0,0 km²` sobre o Guaíba).
2. **Integração de 6 pilares urbanos:** Segurança Viária (EPTC/OSM), Acesso e Inclusão Social (IBGE Censo 2022/CNES/INEP/CRAS), Integração Modal (paradas e terminais EPTC), Relevo e Meio Ambiente (declividade por rua + áreas verdes), Polos Geradores/Comércio e Conectividade Cicloviária.
3. **Modelagem em camadas sem *data leakage*:**
   - **Não supervisionado (`clustering.py`):** descoberta de perfis urbanos (`K-Means k=5`) sobre `18` variáveis ortogonais (`|ρ| <= 0,82`) com ponderação de déficit pela demanda real.
   - **Validação externa (`eval_assertividade.py`):** prova de capacidade preditiva sobre sinistros reais da EPTC removendo todas as colunas de acidentes de `X` e validando em bairros inéditos (`StratifiedGroupKFold`).
   - **Supervisionado explicável (`train_mlflow.py` + `predict.py`):** `RandomForestClassifier` com `shap.TreeExplainer` para converter clusters discretos em ranking contínuo (`0–100`) e gerar os 3 fatores determinantes por hexágono para o mapa interativo.

---

## Arquitetura e Linhagem de Dados

```mermaid
flowchart TD
    A["Fontes Públicas Oficiais (EPTC, IBGE 2022, OSM, CNES, INEP, CRAS, SMAMUS)"] --> B["src/pipeline/build_grid.py (EPSG:31982)"]
    B --> C["Malha Base: 3.166 hexágonos terrestres (R = 250 m | 0 km² de água)"]
    C --> D["src/pipeline/aggregate_pillars.py (6 pilares + IDW de declividade)"]
    D --> E["Dataset Gold v2: dataset_zonas_poa.gpkg / .csv (44 cols | 2.249 viavel_ml)"]
    E --> F["EDA Gold v2: 01_eda_gold.ipynb (Spearman 27 -> 18 features + PCA)"]
    E --> G["Exp. 2 MLflow: eval_assertividade.py (Validação externa sem leakage por bairro)"]
    F --> H["Exp. 1 MLflow: clustering.py (KDE/DBSCAN + K-Means k=5 nas 18 features)"]
    H --> I["data/4_gold/zonas_clusterizadas.csv (2.249 zonas + 5 perfis urbanos)"]
    I --> J["Exp. 3 MLflow: train_mlflow.py (Tuning RF 12 configs + SHAP global)"]
    J --> K["src/ml/predict.py (Score 0-100 + SHAP local + reinserção das 917 inviáveis)"]
    K --> L["mapa_prioridade_poa.geojson (EPSG:4326 | 3.166 zonas | 50 propriedades)"]
    L --> M["Aplicação Web (web/): Mapa Interativo, Gráficos e Regiões (Leaflet)"]
```

```text
Fontes Brutas (data/1_raw, data/3_done)
  │
  ├─► src/pipeline/build_grid.py
  │     └─► data/2_processing/malha_hex_250m_poa.gpkg        [EPSG:31982 | 3.166 hexágonos terrestres]
  │
  ├─► src/pipeline/aggregate_pillars.py
  │     └─► data/4_gold/dataset_zonas_poa.gpkg | .csv        [Gold v2 | 44 colunas | IDW de declividade]
  │         data/4_gold/tabela_mestra_zonas_poa.geojson      [EPSG:4326 | Grupos A + B]
  │
  ├─► src/ml/eval_assertividade.py                           [Exp. 2 MLflow | Validação externa sem leakage]
  │
  ├─► src/ml/clustering.py                                   [Exp. 1 MLflow | K-Means k=5, 18 features]
  │     └─► data/4_gold/zonas_clusterizadas.csv              [2.249 zonas viáveis + perfis urbanos]
  │
  ├─► src/ml/train_mlflow.py                                 [Exp. 3 MLflow | RF tuning + SHAP global]
  │
  └─► src/ml/predict.py                                      [Scoring 0–100 + SHAP local + 917 zonas inviáveis]
        └─► data/4_gold/mapa_prioridade_poa.geojson          [EPSG:4326 | 3.166 zonas | 50 propriedades]
            web/public/data/mapa_prioridade_poa.geojson      [Consumido por web/ (Mapa, Gráficos e Regiões)]
```

---

## Principais Indicadores Auditados

| Dimensão | Métrica / Resultado |
| :--- | :--- |
| **Malha hexagonal (`EPSG:31982`)** | `3.166` hexágonos terrestres, `476,68 km²`, `94/94` bairros, `0,0 km²` de água, `0` geometrias inválidas |
| **Viabilidade para ML (`viavel_ml`)** | `2.249` zonas viáveis (`876` sem malha viária + `41` inviáveis por declividade `> 8%`) |
| **Conservação na agregação** | `1.549 / 1.549` acidentes (`100%`), `1.640` pts de gravidade, `1.329.874` hab (`99,99%`), `28.424` cruzamentos únicos |
| **Imputação espacial de declividade (IDW)** | `0` nulos em `viavel_ml` (`1.881` medidas originais, `328` IDW `k=6 / 1.000 m`, `40` mediana do bairro) |
| **Seleção de features (EDA Gold v2)** | `18` variáveis ortogonais (`max |Spearman ρ| = 0,82`); `8` componentes PCA = `82,8%` da variância |
| **Validação externa (MLflow Exp. 2)** | `RandomForestClassifier`: `ROC-AUC = 0,8948 ± 0,0151`, `PR-AUC = 0,5807`, `Recall@Top20% = 66,5%` em bairros inéditos |
| **Modelo explicativo (MLflow Exp. 3)** | `RandomForestClassifier` (`k=5`): `F1-macro = 0,9238`, `Balanced Accuracy = 0,9203`, `ROC-AUC OvR = 0,9937`, `overfit_gap = 0,0682` |
| **Garantia de qualidade (CI)** | `32` testes automatizados (`27` no CI após `git pull` + `5` testes geométricos da malha local) + `ruff check` sem erros |

---

## Estrutura do Repositório

```text
eld_dataset/
├── docs/
│   ├── arquitetura_e_fluxo.md     # Arquitetura, linhagem, divisão de tarefas e contrato Web
│   ├── schema_dataset.md          # Dicionário das 44 colunas do Gold v2 + 7 colunas de ML
│   ├── estrategia_ml_mlflow.md    # Pré-processamento, 18 features, MLflow e histórico v1 -> v2
│   ├── guia_ml_testes.md          # Guia operacional de testes, experimentos ML e MLflow UI
│   └── archive_eda/               # Notas metodológicas da limpeza inicial dos pilares
├── data/
│   ├── 1_raw/                     # (Ignorado no Git) Bases brutas originais
│   ├── 2_processing/              # (Ignorado no Git) Malha base intermediária
│   ├── 3_done/                    # (Ignorado no Git) Camadas limpas por pilar
│   └── 4_gold/                    # (Versionado no Git) Contratos oficiais Gold v2, clusters e mapa final
│       ├── dataset_zonas_poa.gpkg
│       ├── dataset_zonas_poa.csv
│       ├── tabela_mestra_zonas_poa.geojson
│       ├── zonas_clusterizadas.csv
│       └── mapa_prioridade_poa.geojson
├── notebooks/
│   ├── eda/                       # Notebooks de coleta, limpeza e auditoria por pilar
│   └── ml_experiments/            # 01_eda_gold.ipynb, 02_rf_clusters_e_priorizacao.ipynb, ml_dataset.csv, pca_df.csv
├── reports/
│   └── clusterizacao/             # Tabelas comparativas, perfis e rótulos das tentativas de clusterização
├── src/
│   ├── pipeline/                  # Engenharia de dados: build_grid.py, aggregate_pillars.py, preview_map.py
│   ├── ml/                        # Modelagem: clustering.py, eval_assertividade.py, train_mlflow.py, predict.py
│   └── coleta_legada/             # Scripts e geojsons auxiliares da fase inicial de coleta
├── web/                           # Aplicação web estática (HTML/CSS/JS + Leaflet)
│   ├── index.html                 # Mapa principal (prioridade ML, ruas/hexágonos, filtros e SHAP)
│   ├── graficos.html              # Painel analítico com dados reais por bairro e eixo customizável
│   ├── regioes.html               # Mapa de clusters v2 (k=5, 2.249 zonas viáveis)
│   ├── modelos.html               # Painel de experimentos MLflow (ocultável em site-config.js)
│   ├── data-config.js             # Configuração centralizada das fontes de dados da interface
│   ├── public/data/               # GeoJSONs (prioridade ML, Gold v2, ruas), clusters v2 e catálogo
│   └── README.md                  # Documentação da aplicação web
├── tests/                         # test_grid.py, test_dataset.py, test_pipeline_unit.py, test_ml.py, test_web_contract.py
├── .github/workflows/ci.yml       # Pipeline de CI (ruff + unittest)
├── pyproject.toml                 # Regras do linter (ruff)
├── requirements.txt               # Dependências Python compatíveis com MLflow 2.x
├── MODEL_CARD.md                  # Model Card completo (finalidade, desempenho, limitações, ética/LGPD e uso)
└── README.md
```

> **Política de versionamento de dados:** `/data/*` é ignorado no Git (bases brutas/intermediárias excedem `640 MB`), com exceção explícita de `data/4_gold/` (excluindo `*.html`) e `web/public/data/`, permitindo reprodução imediata das etapas de ML e Web após o `git pull`.

---

## Documentação Técnica

- [`MODEL_CARD.md`](MODEL_CARD.md) — Model Card oficial do modelo v2 (finalidade sustentável, dados, treinamento, desempenho, limitações/vieses, ética/LGPD e condições de uso).
- [`docs/arquitetura_e_fluxo.md`](docs/arquitetura_e_fluxo.md) — arquitetura do monorepo, linhagem de dados, regras metodológicas travadas e contrato JSON da Web.
- [`docs/schema_dataset.md`](docs/schema_dataset.md) — especificação completa das `44` colunas do Dataset Gold v2 e `7` colunas do Grupo C, com fontes e regras de agregação.
- [`docs/estrategia_ml_mlflow.md`](docs/estrategia_ml_mlflow.md) — pré-processamento, seleção das `18` features, desenho experimental sem *data leakage* e histórico de auditoria v1 -> v2.
- [`docs/guia_ml_testes.md`](docs/guia_ml_testes.md) — passo a passo para executar testes de ML, rodar os 3 experimentos no MLflow e abrir a interface local.
- [`web/README.md`](web/README.md) — arquitetura da aplicação web, filtros, catálogo de gráficos e atualização de camadas.

---

## Instalação e Execução

### 1. Configurar ambiente Python

```bash
# Criar e ativar o ambiente virtual na raiz do projeto
python3 -m venv .venv
source .venv/bin/activate          # Windows (PowerShell): .venv\Scripts\Activate.ps1

# Instalar dependências
pip install -r requirements.txt
```

### 2. Abrir a aplicação web (requer apenas `git pull`)

```bash
python3 -m http.server 8000 --directory web
```

Acesse `http://localhost:8000` no navegador. Não abra `index.html` via protocolo `file://`, pois navegadores bloqueiam requisições `fetch` de GeoJSON local.

### 3. Executar testes automatizados e linter

```bash
python -m unittest discover -s tests -v
ruff check src/pipeline/ src/ml/ tests/
```

### 4. Executar experimentos de ML e abrir o MLflow UI

```bash
python -m src.ml.clustering --tentativa minha_rodada_v2 --k 5 --mlflow
python -m src.ml.eval_assertividade
python -m src.ml.train_mlflow
python -m src.ml.predict

# Interface web do MLflow (http://127.0.0.1:5000; no macOS, use --port 5001 se a 5000 estiver ocupada)
mlflow ui --backend-store-uri sqlite:///mlflow.db --host 127.0.0.1 --port 5000
```

Para detalhes de parâmetros, artefatos e resolução de problemas, consulte [`docs/guia_ml_testes.md`](docs/guia_ml_testes.md).

### 5. Reexecutar o pipeline geoespacial completo *(requer bases em `data/1_raw/` e `data/3_done/`)*

```bash
python -m src.pipeline.build_grid
python -m src.pipeline.aggregate_pillars
python -m src.pipeline.preview_map   # Opcional: gera preview standalone em data/4_gold/preview_dataset.html
```

---

## Stack Tecnológica

| Camada | Tecnologias |
| :--- | :--- |
| **Geoespacial e ETL** | Python 3.12, GeoPandas, Shapely, Pyogrio, PyProj, OSMnx, SciPy (`cKDTree` para IDW) |
| **Machine Learning e Tracking** | scikit-learn, SHAP (`TreeExplainer`), MLflow 2.x (SQLite), Pandas, NumPy, Matplotlib, Seaborn |
| **Aplicação Web** | HTML5, CSS3, JavaScript (ES6+), Leaflet 1.9, SVG nativo |
| **Qualidade e CI** | `unittest`, Ruff, GitHub Actions |

---

## Equipe (Grupo 5)

- Wesley Stark Ferreira
- Lorenzo Marques Conceição
- Gabrielli Borba de Oliveira
- Mariana Isabela Torres
- Miguel Rusch Rodrigues
- Eduardo Henrique Leite Calvani
