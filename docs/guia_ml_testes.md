# Guia de Execução — Testes Automatizados, Machine Learning e MLflow

Documentação operacional para executar a suíte de testes, reproduzir os três experimentos de modelagem em `src/ml/` e inspecionar métricas, artefatos e modelos registrados na interface web do MLflow.

---

## 1. Pré-requisitos e Ambiente

Todos os comandos abaixo assumem o diretório raiz do repositório como diretório de trabalho.

```bash
# Criar ambiente virtual (caso ainda não exista)
python3 -m venv .venv

# Ativar ambiente virtual
# macOS / Linux:
source .venv/bin/activate
# Windows (PowerShell):
.venv\Scripts\Activate.ps1

# Instalar dependências (faixas compatíveis com MLflow 2.x, pandas < 3 e SQLAlchemy 2.0)
pip install -r requirements.txt
```

Para confirmar a integridade das dependências instaladas:

```bash
pip check
```

---

## 2. Testes Automatizados e Verificação de Código

A suíte utiliza `unittest` (biblioteca padrão) e `ruff` (regras em `pyproject.toml`), reproduzindo exatamente o pipeline de CI definido em `.github/workflows/ci.yml`.

### Testes da camada de Machine Learning (`tests/test_ml.py`)

```bash
python -m unittest tests/test_ml.py -v
```

Validações cobertas (`9` testes):
- **Prevenção de *data leakage*:** garante que nenhuma coluna de acidentes (`qtd_acidentes_ciclistas`, `indice_gravidade_total`, `qtd_feridos_ciclistas`, `qtd_fatais_ciclistas`) entra em `X` no Experimento 2 (`eval_assertividade.py`).
- **Pré-processamento:** confirma `2.249` zonas `viavel_ml` e ausência de `NaN`/`Inf` após imputação, `log1p` e padronização.
- **Ortogonalidade das features:** valida as `18` `SELECTED_FEATURES` (incluindo `declividade_media_pct_imputada` e excluindo colunas redundantes).
- **Guarda anti-rural:** valida os perfis de `data/4_gold/zonas_clusterizadas.csv` e garante disparo de `ALERTA CRÍTICO` caso um cluster rural de baixa densidade receba rótulo prioritário.
- **Pipeline RF, SHAP e scoring:** testa `predict_proba`, soma multiclasse do SHAP (formatos 3D e lista 2D), proteção rural no `score_prioridade` e geração contextual de `principais_motivos`.
- **Contrato do GeoJSON final:** valida `3.166` zonas, `41` `Inviável - Relevo`, `876` `Sem Malha Viária`, `2.249` viáveis e espelhamento em `web/public/data/mapa_prioridade_poa.geojson`.

### Suíte completa e linter

```bash
# Executa a suíte completa de testes (32 no total; 27 rodam após git pull e 5 de malha exigem build_grid.py)
python -m unittest discover -s tests -v

# Executa o linter configurado em pyproject.toml
ruff check src/pipeline/ src/ml/ tests/
```

---

## 3. Execução dos Experimentos de ML e Exportação

Todos os scripts registram runs no banco local SQLite `mlflow.db` (ignorado pelo Git) na raiz do repositório.

### Experimento 1 — Clusterização dos 6 Pilares (`01_clusterizacao_pilares`)

```bash
# Nova tentativa comparativa (não altera data/4_gold/zonas_clusterizadas.csv)
python -m src.ml.clustering --tentativa minha_rodada_v2 --k 5 --mlflow

# Para promover o resultado a oficial (atualiza data/4_gold/zonas_clusterizadas.csv):
python -m src.ml.clustering --tentativa minha_rodada_v2 --k 5 --mlflow --oficial
```

Notas operacionais:
- Utilize um nome inédito em `--tentativa`; o script bloqueia sobrescrita acidental de relatórios já existentes em `reports/clusterizacao/`.
- Parâmetros opcionais úteis: `--ks 3,4,5,6`, `--scalers standard,robust`, `--hdbscan`, `--sem col1,col2`, `--com col3`.

### Experimento 2 — Validação Externa de Assertividade (`02_assertividade_externa_risco`)

```bash
python -m src.ml.eval_assertividade
```

Executa validação cruzada espacial por bairro (`StratifiedGroupKFold` / `GroupKFold`, `5` folds) comparando `RandomForestClassifier`, `GradientBoostingClassifier`, `LogisticRegression` e `RandomForestRegressor` sem colunas de sinistros em `X`. Registra curvas ROC/PR, matriz de confusão, *Feature Importance* e o modelo `poa_ciclovias_risco_rf`.

### Experimento 3 — Random Forest Explicativo sobre Clusters (`03_rf_explicativo_clusters`)

```bash
# Opcional: executa apenas a auditoria demográfica dos clusters sem treinar
python -m src.ml.train_mlflow --audit-only

# Tuning completo (12 configurações em StratifiedKFold de 5 folds) + SHAP global
python -m src.ml.train_mlflow
```

Seleciona o melhor modelo (`tag best_model = 'true'`), gera `shap_summary.png`, `confusion_matrix.png` e `cluster_metadata.json`, e registra `poa_ciclovias_clusters_rf` no Model Registry local.

### Inferência, Explicabilidade Local (SHAP) e Exportação Web

```bash
python -m src.ml.predict
```

Carrega o modelo vencedor do Experimento 3 diretamente do `mlflow.db`, calcula `prob_cluster_critico_rf`, `score_prioridade` (`0–100`), `nivel_prioridade` e os 3 `principais_motivos` por hexágono via `shap.TreeExplainer`, reinsere as `917` zonas inviáveis e grava o GeoJSON final (RFC 8259, `EPSG:4326`) em:
- `data/4_gold/mapa_prioridade_poa.geojson`
- `web/public/data/mapa_prioridade_poa.geojson`

---

## 4. Abertura da Interface Web do MLflow

Na raiz do repositório, com a `.venv` ativada:

```bash
mlflow ui --backend-store-uri sqlite:///mlflow.db --host 127.0.0.1 --port 5000
```

Acesse `http://127.0.0.1:5000` no navegador. Para encerrar o servidor, pressione `Ctrl+C` no terminal.

### Resolução de problemas comuns

- **Porta `5000` ocupada no macOS (`Address already in use`):** o serviço AirPlay Receiver do macOS frequentemente reserva a porta `5000`. Inicie na porta `5001`:
  ```bash
  mlflow ui --backend-store-uri sqlite:///mlflow.db --host 127.0.0.1 --port 5001
  ```
  e acesse `http://127.0.0.1:5001`.
- **Banco `mlflow.db` vazio ao abrir o painel:** o arquivo `mlflow.db` é local e ignorado no Git. Execute ao menos um dos scripts da Seção 3 antes de abrir a interface.
- **Conflito de dependências ao instalar pacotes:** verifique se está utilizando Python `3.12` com `mlflow>=2.18,<3`, `pandas>=2.2,<3`, `packaging>=24,<25` e `SQLAlchemy>=2.0,<2.1` (já definidos em `requirements.txt`).

---

## 5. Guia Rápido de Inspeção no MLflow

| Experimento | Métricas principais | Artefatos e registros relevantes |
| :--- | :--- | :--- |
| `01_clusterizacao_pilares` | `silhouette`, `davies_bouldin`, `calinski_harabasz`, `pct_ruido` | Parâmetros de `algoritmo`, `k` e `escalonador` (confrontar com perfis em `reports/clusterizacao/`). |
| `02_assertividade_externa_risco` | `roc_auc`, `pr_auc`, `recall_top20pct`, `f1`, `r2`, `spearman` | `roc_curve.png`, `pr_curve.png`, `confusion_matrix.png`, `feature_importance.png` e modelo `poa_ciclovias_risco_rf`. |
| `03_rf_explicativo_clusters` | `f1_macro`, `balanced_accuracy`, `roc_auc_ovr`, `log_loss`, `overfit_gap` | Run marcada com `tags.best_model = true`, `shap_summary.png`, `cluster_metadata.json` e modelo `poa_ciclovias_clusters_rf`. |
