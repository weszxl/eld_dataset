# Arquitetura, Linhagem de Dados e Guia do Grupo

Documento central de alinhamento das **3 duplas (6 integrantes)** do projeto de **Priorização de Ciclovias Alimentadoras em Porto Alegre (RS)**.

---

## 1. Objetivo e Estado Atual do Projeto

O sistema cruza **6 pilares urbanos** (Segurança Viária, Acesso e Inclusão Social, Integração Modal, Meio Ambiente/Relevo, Polos Geradores e Conectividade Cicloviária) em uma grade uniforme de hexágonos de Porto Alegre para ranquear áreas prioritárias para novas ciclovias e apresentá-las em uma plataforma web interativa.

### O que JÁ foi feito e validado (não refazer)
- **Malha hexagonal terrestre (`R = 250 m`):** `3.166` hexágonos em `EPSG:31982` (`476,68 km²`, `0,0 km²` sobre a água do Guaíba, `94/94` bairros cobertos, `0` sobreposições, `0` geometrias inválidas).
- **Dataset Gold v2 consolidado (`data/4_gold/dataset_zonas_poa.gpkg`):** `3.166` zonas × `44` colunas (Grupos A + B), sendo **`2.249` zonas viáveis para ML (`viavel_ml == True`)**, `876` sem malha viária (ilhas/parques/rural fechado) e `41` inviáveis por relevo (`declividade_media_pct > 8%`). Inclui `declividade_media_pct_imputada` (**0 nulos** em `viavel_ml` via IDW espacial `k=6, 1.000 m` + mediana do bairro) e `declividade_origem` (`1.881 original`, `328 idw`, `40 mediana_bairro`).
- **Conservação auditada na agregação:**
  - `1.549 / 1.549` acidentes (`100%`) e `1.640` de gravidade total (`1.500` feridos + `28` fatais × 5), já vindos alinhados do `limpo_03_geolocalizacao_acidentes.geojson`.
  - `1.329.874` habitantes (`99,99%` da população de POA) via interpolação areal.
  - `28.424` cruzamentos únicos (`u/v` grau `>= 3`, sem dupla contagem).
  - `5.845` paradas TP (`219` terminais), `1.858` polos geradores (`808` escolas + `183` CNES + `35` assistência + `832` lazer/comércio sem duplicar saúde/educação), `94/94` bairros casados no comércio e `63,5 km` de ciclovias existentes.
- **EDA Gold v2 concluída (`notebooks/ml_experiments/01_eda_gold.ipynb`):** validação visual/espacial do IDW, perfil de assimetria (`log1p`), corte de colinearidade por Spearman (`27 → 18` `SELECTED_FEATURES`, max `|ρ| = 0,82`) e PCA completo (`8` componentes = `82,8%` da variância).
- **Experimentos ML v1 já na `main`:** clusterização v1 (`src/ml/clustering.py` → `data/4_gold/zonas_clusterizadas.csv`) e validação externa sem vazamento no MLflow (`src/ml/eval_assertividade.py` — `RandomForestClassifier` com `ROC-AUC = 0,8948`).
- **Aplicação Web integrada (`web/`):** site interativo em HTML/CSS/JS + Leaflet (`index.html`, `regioes.html`, `graficos.html`, `modelos.html`) já sincronizado com o GeoJSON Gold v2 (`web/public/data/tabela_mestra_zonas_poa.geojson`).
- **Testes automatizados verdes:** `24` testes passando em `tests/` (`test_grid`, `test_dataset`, `test_pipeline_unit`, `test_ml`, `test_web_contract` — 1 skipped aguardando `mapa_prioridade_poa.geojson`) + `ruff check` sem erros.

---

## 2. Estrutura Oficial do Repositório (Monorepo)

Organização por **etapa/responsabilidade** (nunca por nome de integrante):

```text
eld_dataset/
├── docs/
│   ├── arquitetura_e_fluxo.md     # Este guia (arquitetura, tarefas, regras, contrato Web)
│   ├── schema_dataset.md          # Contrato oficial das 44 + 7 colunas e fontes
│   ├── estrategia_ml_mlflow.md    # Estratégia de ML, experimentos MLflow e assertividade
│   └── archive_eda/               # Notas metodológicas históricas da limpeza dos pilares
├── data/                          # (/data/* no .gitignore, exceto !/data/4_gold/)
│   ├── 1_raw/                     # (Ignorado) Bases brutas originais
│   ├── 2_processing/              # (Ignorado) Malha base (malha_hex_250m_poa.gpkg)
│   ├── 3_done/                    # (Ignorado) Camadas limpas por pilar
│   └── 4_gold/                    # (Versionado) Contratos entre duplas (Gold v2 -> Clusterizado -> Web)
├── notebooks/
│   ├── eda/                       # Notebooks exploratórios e limpeza por pilar (histórico)
│   └── ml_experiments/            # EDA do Gold v2 (01_eda_gold.ipynb) e protótipos de ML
├── reports/
│   └── clusterizacao/             # Tabelas comparativas e perfis das tentativas de clusterização
├── src/
│   ├── pipeline/                  # DUPLA 1: build_grid.py, aggregate_pillars.py, preview_map.py
│   ├── ml/                        # DUPLA 2: clustering.py, eval_assertividade.py, train_mlflow.py, predict.py
│   └── coleta_legada/             # Scripts e geojsons auxiliares da fase inicial de coleta
├── web/                           # DUPLA 3: aplicação web interativa (HTML/CSS/JS + Leaflet)
│   ├── index.html                 # Mapa principal (ruas coloridas / hexágonos + filtros)
│   ├── regioes.html               # Mapa de clusters / perfis de zonas
│   ├── graficos.html              # Painel de gráficos interativos
│   ├── modelos.html               # Painel de experimentos MLflow (ocultável via site-config.js)
│   ├── data-config.js             # Caminhos centralizados dos dados consumidos pelo site
│   ├── dados-mockados/            # CSV provisório de clusters para a aba de regiões
│   ├── public/data/               # GeoJSONs (zonas Gold v2 e ruas), modelos.json e fixtures demo/
│   └── README.md                  # Guia detalhado da aplicação Web
├── tests/                         # test_grid.py, test_dataset.py, test_pipeline_unit.py, test_ml.py, test_web_contract.py
├── pyproject.toml                 # Configuração oficial do linter (ruff)
├── requirements.txt
└── README.md
```

### Regras de Git e `.gitignore`
- No `.gitignore`, usamos `/data/*` com exceção `!/data/4_gold/` (ignorando `/data/4_gold/*.html`): assim `1_raw/` (`560 MB`), `2_processing/` e `3_done/` (`85 MB`) ficam fora do Git, enquanto **`data/4_gold/` (~6,9 MB)** e **`web/public/data/`** são versionadas para que as Duplas 2 e 3 recebam o dataset oficial direto no `git pull`.
- `mlruns/`, `mlflow.db` e `mlflow.db-*` ficam no `.gitignore` para não subir artefatos locais pesados do MLflow.
- **Fluxo de branches:** `main` sempre estável; cada tarefa trabalha em branch própria (`feat/pipeline-dados`, `feat/eda-gold`, `feat/ml-clustering`, `feat/ml-mlflow`, `feat/web-mapa`, `feat/web-dashboard`).

---

## 3. Linhagem dos Datasets (Qual Arquivo Entra em Qual Etapa)

```text
[1] data/2_processing/malha_hex_250m_poa.gpkg  (FEITO — EPSG:31982, 3.166 hexágonos)
         │  python -m src.pipeline.aggregate_pillars
         ▼
[2] data/4_gold/dataset_zonas_poa.gpkg | .csv  (FEITO v2 — Grupos A + B, 44 colunas, IDW de declividade)
    • Entrada do Não Supervisionado e da Validação Externa (filtrar viavel_ml == True -> 2.249 zonas)
    • Versão WGS84 Gold v2 já sincronizada no site: web/public/data/tabela_mestra_zonas_poa.geojson
         ├──► python -m src.ml.eval_assertividade  (Exp. 2 MLflow — validação externa sem data leakage)
         │
         │  python -m src.ml.clustering  (Exp. 1 MLflow — KDE/DBSCAN + Clusterização sobre os 6 pilares)
         ▼
[3] data/4_gold/zonas_clusterizadas.csv  (v1 PRONTA / v2 PENDENTE — + kde_acidentes, is_hotspot_acidentes, cluster_id, perfil_zona)
    • Entrada do Supervisionado (Random Forest explicativo + SHAP no MLflow)
         │  python -m src.ml.train_mlflow  ->  python -m src.ml.predict
         ▼
[4] data/4_gold/mapa_prioridade_poa.geojson  (ENTREGA FINAL — EPSG:4326, Grupos A + B + C)
    • Copiado para web/public/data/mapa_prioridade_poa.geojson (consumido pela Dupla 3)
```

---

## 4. Comandos Essenciais

```bash
# Ativar ambiente virtual
source .venv/bin/activate

# Dupla 1 — Gerar malha, dataset Gold v2 e preview rápido em HTML único
python -m src.pipeline.build_grid
python -m src.pipeline.aggregate_pillars
python -m src.pipeline.preview_map

# Dupla 2 — Clusterização (Exp. 1), Validação Externa (Exp. 2) e interface MLflow
python -m src.ml.clustering --mlflow
python -m src.ml.eval_assertividade
mlflow ui --backend-store-uri sqlite:///mlflow.db

# Dupla 3 — Abrir a plataforma web oficial em http://localhost:8000
python3 -m http.server 8000 --directory web

# Validar todos os testes e lint
python -m unittest discover -s tests -v
ruff check src/pipeline/ src/ml/ tests/
```

---

## 5. Divisão de Tarefas para 6 Pessoas (Trabalho em Paralelo)

| Pessoa | Dupla | Branch | Foco Principal | Entregável Concreto | Status |
| :---: | :---: | :--- | :--- | :--- | :---: |
| **1** | Dados | `feat/pipeline-dados` | `.gitignore`, pipeline Gold v2 (com IDW de declividade), CI, testes e manutenção da `main` | `src/pipeline/*` + Gold v2 distribuído | ✅ Concluído |
| **2** | Dados/EDA | `feat/eda-gold-v2` | EDA do Gold (`2.249` `viavel_ml`): validação IDW, assimetrias (`log1p`), Spearman (`18` `SELECTED_FEATURES`) e PCA | `notebooks/ml_experiments/01_eda_gold.ipynb` | ✅ Concluído |
| **3** | ML | `feat/ml-clustering` | KDE/DBSCAN + Clusterização de todos os pilares (`K-Means`/`HDBSCAN`/`GMM`) + nomeação de `perfil_zona` (corrigir v2 com Gold v2 + `SELECTED_FEATURES` + bug rural) | `src/ml/clustering.py` + `data/4_gold/zonas_clusterizadas.csv` | 🔄 v1 pronta / v2 pendente |
| **4** | ML | `feat/ml-mlflow` | Validação externa no MLflow (`eval_assertividade.py` ✅ v1), treino RF explicativo (`train_mlflow.py`), SHAP (`principais_motivos`), `score_prioridade` e exportação GeoJSON final | `src/ml/eval_assertividade.py`, `train_mlflow.py`, `predict.py`, `tests/test_ml.py` + `mapa_prioridade_poa.geojson` | 🔄 Em andamento |
| **5** | Web | `feat/integrate-web` | App em `web/` (mapa de ruas/hexágonos, satélites, tooltips, filtros), integração inicial com Gold v2 | `web/` (`index.html`, `app.js`, `regioes.html`, etc.) | ✅ Base integrada |
| **6** | Web | `feat/web-dashboard` | Conectar `regioes.html` aos clusters reais v2, `graficos.html` aos dados reais, troca final para `mapa_prioridade_poa.geojson` e apresentação | Dashboard conectado aos dados reais + demo e slides | 🔄 Em andamento |

**Sincronização:** **Marco 1 (concluído):** Gold v2 (`44` colunas) + EDA v2 (`18` features) + base Web integrada na `main` → **Marco 2 (atual):** Pessoa 3 fecha `zonas_clusterizadas.csv` **v2** e Pessoa 4 conclui `train_mlflow.py` + `predict.py` + re-run v2 de `eval_assertividade.py` → **Marco 3:** Dupla 3 conecta os clusters v2, gráficos reais e o `mapa_prioridade_poa.geojson` final no site.

---

## 6. Regras Travadas e Armadilhas Proibidas ("Não Faça Isso")

1. **Não refazer a malha via `osmnx.geocode_to_gdf`:** ele inclui a água do Guaíba; use sempre `malha_hex_250m_poa.gpkg`.
2. **Não cruzar `limpo_02` em `limpo_03` por posição de linha:** `limpo_03` já contém `feridos`, `fatais` e `indice_gravidade` alinhados.
3. **Não misturar `pct_idosos` dentro de `indice_vulnerabilidade_social`:** em Porto Alegre, idosos correlacionam com renda alta/centro; mantenha como eixo separado.
4. **Não alegar dados de PcD no modelo:** a base agregada por setor do Censo 2022 não traz PcD (apenas `14` escolas de educação especial dentro das `808` escolas).
5. **Não preencher `NaN` de `declividade_media_pct` (`16,4%`) com `0`:** isso mascara possíveis morros em vias sem nome no OSM. Na modelagem de ML, use sempre **`declividade_media_pct_imputada`** (já gerada no Gold v2 via IDW espacial `k=6, 1.000 m` + mediana do bairro), mantendo `inviavel_relevo` travado apenas na declividade medida (`> 8%`).
6. **Não deletar zonas inviáveis do GeoJSON Web:** filtre `viavel_ml == True` no treino do ML, mas mantenha todas as `3.166` zonas no GeoJSON marcadas com `nivel_prioridade` (`"Inviável - Relevo"` ou `"Sem Malha Viária"`) para não abrir buracos no mapa.
7. **Não cometer *data leakage* no MLflow:** nunca avalie assertividade real prevendo um `score` calculado a partir das mesmas features `X` (ver `docs/estrategia_ml_mlflow.md`).
8. **Respeitar CRS sempre:** cálculos métricos em `EPSG:31982`; GeoJSON Web em `EPSG:4326`; `pontos_interesse_classificados.csv` já nasce em `EPSG:31982`.

---

## 7. Contrato Web — Exemplo Real de 1 Feature do GeoJSON (`POA_0895`)

A Dupla 3 já pode programar o site contra este formato exato (valores dos Grupos A e B reais do dataset Gold; Grupo C ilustrativo até a entrega da Dupla 2):

```json
{
  "type": "Feature",
  "properties": {
    "id_zona": "POA_0895",
    "bairro_referencia": "Independência",
    "area_km2": 0.16238,
    "is_rural": false,
    "declividade_media_pct": 4.33,
    "declividade_media_pct_imputada": 4.33,
    "declividade_origem": "original",
    "inviavel_relevo": false,
    "extensao_viaria_metros": 2603.2,
    "viavel_ml": true,
    "km_ciclovias_existentes": 0.0,
    "centroide_lat": -30.028981,
    "centroide_lon": -51.216626,
    "qtd_acidentes_ciclistas": 10,
    "indice_gravidade_total": 15,
    "velocidade_media_vias_kmh": 41.6,
    "densidade_cruzamentos_km2": 98.53,
    "score_fluxo_motorizado": 1.87,
    "qtd_paradas_terminais_tp": 10,
    "distancia_ciclovia_km": 0.214,
    "populacao_total": 2924.8,
    "renda_mediana_resp": 4557.2,
    "pct_area_fcu": 0.0,
    "pct_idosos": 27.47,
    "indice_vulnerabilidade_social": 0.0871,
    "qtd_polos_geradores": 3,
    "comercios_por_km2_bairro": 7170.4,
    "pct_area_verde": 0.72,
    "is_hotspot_acidentes": true,
    "cluster_id": 0,
    "perfil_zona": "Crítica: Alto Risco Viário + Déficit Cicloviário",
    "prob_cluster_critico_rf": 0.91,
    "score_prioridade": 88.4,
    "nivel_prioridade": "Crítica",
    "principais_motivos": "Alta gravidade de acidentes, 0 km de ciclovia, alta densidade de paradas TP"
  },
  "geometry": { "type": "MultiPolygon", "coordinates": ["..."] }
}
```
