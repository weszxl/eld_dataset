# Priorização de Ciclovias — Porto Alegre (RS)

[![CI — Qualidade e Contrato de Dados](https://github.com/weszxl/eld_dataset/actions/workflows/ci.yml/badge.svg)](https://github.com/weszxl/eld_dataset/actions/workflows/ci.yml)
![Python 3.12](https://img.shields.io/badge/python-3.12-blue)

Pipeline de Engenharia de Dados geoespacial, modelagem de Machine Learning (com rastreamento de assertividade no MLflow) e plataforma web interativa para priorização de novas ciclovias alimentadoras em Porto Alegre, integrando **6 pilares urbanos** em uma malha hexagonal terrestre (`R = 250 m`).

---

## Visão Geral do Projeto

* **Unidade espacial:** `3.166` hexágonos terrestres de **250 m de raio** em `EPSG:31982` (`476,68 km²`, `94/94` bairros, `0,0 km²` sobre a água do Guaíba), sendo **`2.249` zonas viáveis para ML (`viavel_ml`)**.
* **Dataset Gold consolidado:** `data/4_gold/dataset_zonas_poa.gpkg` (`44` colunas — Gold v2 com imputação espacial IDW de declividade) integrando Segurança Viária (EPTC/OSM), Acesso e Inclusão Social (IBGE 2022/CNES/INEP/CRAS), Transporte Público (EPTC), Relevo e Áreas Verdes, Polos Geradores/Comércio e Ciclovias Existentes.
* **Modelagem (Dupla 2):** KDE/DBSCAN + Clusterização sobre todos os pilares → Random Forest explicativo (`y = cluster_id`) + validação de assertividade no **MLflow**.
* **Plataforma Web (Dupla 3):** mapa interativo, filtros e ranking a partir do GeoJSON final em `EPSG:4326`.

---

## Documentação Técnica (`docs/`)

Antes de desenvolver ou abrir uma PR, consulte os contratos oficiais do projeto:

* [`docs/arquitetura_e_fluxo.md`](docs/arquitetura_e_fluxo.md) — arquitetura do monorepo, linhagem dos 4 datasets, divisão das 6 tarefas, regras travadas e contrato Web.
* [`docs/schema_dataset.md`](docs/schema_dataset.md) — dicionário oficial das `44` colunas do Dataset Gold v2 + `7` colunas do Grupo C, fontes e regras de agregação.
* [`docs/estrategia_ml_mlflow.md`](docs/estrategia_ml_mlflow.md) — pré-processamento, `18` `SELECTED_FEATURES`, fluxo de ML (sem *data leakage*) e histórico v1 → v2 no MLflow.

---

## Estrutura do Projeto

```text
eld_dataset/
├── docs/                          # Contratos oficiais, arquitetura e estratégia ML/MLflow
│   └── archive_eda/               # Notas metodológicas históricas da limpeza dos pilares
├── data/
│   ├── 1_raw/                     # (Ignorado no Git) Fontes brutas originais
│   ├── 2_processing/              # (Ignorado no Git) Malha base e CSVs intermediários de EDA
│   ├── 3_done/                    # (Ignorado no Git) Camadas limpas por pilar
│   └── 4_gold/                    # (Versionado no Git) Dataset Gold, clusters e GeoJSON final
│       ├── dataset_zonas_poa.gpkg
│       ├── dataset_zonas_poa.csv
│       ├── tabela_mestra_zonas_poa.geojson
│       ├── zonas_clusterizadas.csv
│       └── mapa_prioridade_poa.geojson
├── notebooks/
│   ├── eda/                       # Notebooks exploratórios e limpeza por pilar
│   └── ml_experiments/            # EDA do Gold (01_eda_gold.ipynb), RF/SHAP (02_*) e CSVs auxiliares (ml_dataset.csv, pca_df.csv)
├── reports/
│   └── clusterizacao/             # Tabelas comparativas e perfis das tentativas de clusterização
├── src/
│   ├── pipeline/                  # DUPLA 1: malha hexagonal, agregação dos pilares e preview web
│   │   ├── build_grid.py
│   │   ├── aggregate_pillars.py
│   │   └── preview_map.py
│   ├── ml/                        # DUPLA 2: clusterização, assertividade MLflow, RF+SHAP e exportação
│   │   ├── clustering.py
│   │   ├── eval_assertividade.py
│   │   ├── train_mlflow.py
│   │   └── predict.py
│   └── coleta_legada/             # Scripts e geojsons auxiliares da fase inicial de coleta
├── web/                           # DUPLA 3: aplicação web interativa (HTML/CSS/JS + Leaflet)
│   ├── index.html                 # Mapa principal (prioridade ML, ruas/hexágonos e filtros)
│   ├── regioes.html               # Mapa de clusters / perfis v2 (k=5, 2.249 zonas)
│   ├── graficos.html              # Painel de gráficos interativos com dados reais
│   ├── modelos.html               # Painel de experimentos MLflow (ocultável via site-config.js)
│   ├── data-config.js             # Caminhos centralizados dos dados consumidos pelo site
│   ├── public/data/               # GeoJSONs (prioridade ML, Gold v2 e ruas), clusters v2 e modelos.json
│   ├── public/videos/             # Vídeo da splash screen inicial
│   └── README.md                  # Documentação detalhada da aplicação Web
├── tests/                         # Testes automatizados (malha, dataset Gold, unitários, ML e Web)
│   ├── test_grid.py
│   ├── test_dataset.py
│   ├── test_pipeline_unit.py
│   ├── test_ml.py
│   └── test_web_contract.py
├── pyproject.toml                 # Configuração oficial do linter (ruff)
├── requirements.txt
└── README.md
```

> **Nota sobre o Git:** `/data/*` é ignorado (bases brutas/intermediárias somam `> 640 MB`), com exceção de `data/4_gold/` (`~6,9 MB`, excluindo `*.html`) e `web/public/data/`, permitindo que todas as duplas recebam o dataset oficial direto no `git pull`.

---

## Como Configurar o Ambiente

1. **Criar o ambiente virtual na raiz do projeto:**
   ```bash
   # macOS / Linux
   python3 -m venv .venv

   # Windows
   python -m venv .venv
   ```

2. **Ativar o ambiente:**
   ```bash
   # macOS / Linux
   source .venv/bin/activate

   # Windows (PowerShell)
   .venv\Scripts\Activate.ps1

   # Windows (CMD)
   .venv\Scripts\activate
   ```

3. **Instalar as dependências:**
   ```bash
   pip install -r requirements.txt
   ```
   > Se adicionar alguma nova biblioteca (ex.: `mlflow`, `shap`), registre-a no `requirements.txt`.

---

## Como Rodar

### Abrir a plataforma web oficial *(Dupla 3)*
```bash
python3 -m http.server 8000 --directory web
```
Acesse <http://localhost:8000> no navegador (não abra `index.html` via `file://`, pois o navegador bloqueia o carregamento dos GeoJSONs). Para detalhes de páginas, filtros e atualização dos arquivos em `web/public/data/`, consulte [`web/README.md`](web/README.md).

### Preview rápido do Dataset Gold *(Dupla 1 — arquivo único HTML)*
```bash
python -m src.pipeline.preview_map
```
Gera `data/4_gold/preview_dataset.html` e abre no navegador com seletor de métricas dos 6 pilares, filtro por bairro, zonas sem ciclovia (`0 km`), morros inviáveis (`> 8%`) e painel de detalhes por hexágono.

### Reexecutar o pipeline de dados completo *(requer bases em `data/1_raw/` e `data/3_done/`)*
```bash
# 1. Gerar malha hexagonal terrestre de Porto Alegre (R = 250 m, EPSG:31982)
python -m src.pipeline.build_grid

# 2. Agregar todos os pilares e gerar data/4_gold/
python -m src.pipeline.aggregate_pillars
```

### Rodar experimentos de ML e acompanhar no MLflow *(Dupla 2)*
```bash
# Executar clusterização (Exp. 1), validação externa (Exp. 2), RF explicativo (Exp. 3) e exportação SHAP
python -m src.ml.clustering --tentativa minha_rodada_v2 --k 5 --mlflow
python -m src.ml.eval_assertividade
python -m src.ml.train_mlflow
python -m src.ml.predict

# Abrir interface visual do MLflow em http://127.0.0.1:5000 (ou --port 5001 no macOS)
mlflow ui --backend-store-uri sqlite:///mlflow.db --host 127.0.0.1 --port 5000
```
Para instruções detalhadas de testes de ML, experimentos e uso do painel do MLflow, consulte [`src/ml/README.md`](src/ml/README.md).

### Rodar testes automatizados e verificação de código
```bash
# Testes de contrato, unitários e integridade espacial
python -m unittest discover -s tests -v

# Linter (regras definidas em pyproject.toml)
ruff check src/pipeline/ src/ml/ tests/
```

---

## Equipe (Grupo 5)

* Wesley Stark Ferreira
* Lorenzo Marques Conceição
* Gabrielli Borba de Oliveira
* Mariana Isabela Torres
* Miguel Rusch Rodrigues
* Eduardo Henrique Leite Calvani
