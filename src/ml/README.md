# Machine Learning, Testes e MLflow (`src/ml/`)

Guia prático para rodar os testes automatizados de ML, executar os 3 experimentos do projeto e abrir o painel visual do **MLflow** no navegador.

---

## 1. Preparar o ambiente (na raiz do repositório)

```bash
# macOS / Linux
source .venv/bin/activate

# Windows (PowerShell)
.venv\Scripts\Activate.ps1

# Instalar / atualizar dependências (compatíveis com MLflow 2.x)
pip install -r requirements.txt
```

---

## 2. Rodar os testes automatizados

```bash
# Apenas os testes de ML (anti-leakage, guarda rural, RF + SHAP e GeoJSON final)
python -m unittest tests/test_ml.py -v

# Suíte completa do repositório (30 testes: malha, Gold, unitários, ML e Web)
python -m unittest discover -s tests -v

# Verificação de estilo e lint
ruff check src/pipeline/ src/ml/ tests/
```

---

## 3. Executar os experimentos de ML (gravando em `mlflow.db`)

Todos os comandos abaixo devem ser rodados **na raiz do repositório**:

### Experimento 1 — Clusterização dos 6 pilares (`01_clusterizacao_pilares`)
```bash
# Rodar uma nova tentativa sem sobrescrever o CSV oficial
python -m src.ml.clustering --tentativa minha_rodada_v2 --k 5 --mlflow

# Para sobrescrever também data/4_gold/zonas_clusterizadas.csv, adicione --oficial
```
> Use sempre um nome inédito em `--tentativa` para não colidir com arquivos já salvos em `reports/clusterizacao/`.

### Experimento 2 — Validação externa de assertividade (`02_assertividade_externa_risco`)
```bash
python -m src.ml.eval_assertividade
```
Avalia `RandomForestClassifier`, `GradientBoostingClassifier`, `LogisticRegression` e `RandomForestRegressor` sem colunas de acidentes em `X` (`StratifiedGroupKFold` por bairro), registrando ROC-AUC, PR-AUC, Recall@Top20% e o modelo `poa_ciclovias_risco_rf`.

### Experimento 3 — Random Forest explicativo sobre clusters (`03_rf_explicativo_clusters`)
```bash
# Opcional: apenas auditar os clusters antes de treinar
python -m src.ml.train_mlflow --audit-only

# Rodar tuning completo (12 combinações em StratifiedKFold) + SHAP global no MLflow
python -m src.ml.train_mlflow
```

### Exportação final para o mapa Web (`mapa_prioridade_poa.geojson`)
```bash
python -m src.ml.predict
```
Carrega o modelo vencedor (`best_model = 'true'`) do Experimento 3 no `mlflow.db`, calcula `score_prioridade` (`0–100`) e os `3` motivos locais via SHAP, reinsere as `917` zonas inviáveis e grava o GeoJSON final em `data/4_gold/mapa_prioridade_poa.geojson` e `web/public/data/mapa_prioridade_poa.geojson`.

---

## 4. Abrir o MLflow no navegador (URL local)

Na raiz do repositório, com a `.venv` ativada:

```bash
mlflow ui --backend-store-uri sqlite:///mlflow.db --host 127.0.0.1 --port 5000
```

Depois, abra no navegador: **<http://127.0.0.1:5000>**

> **Dica para macOS:** se a porta `5000` der erro *"Address already in use"* (o AirPlay Receiver do macOS costuma usar a 5000), troque para a `5001`:
> ```bash
> mlflow ui --backend-store-uri sqlite:///mlflow.db --host 127.0.0.1 --port 5001
> ```
> e acesse **<http://127.0.0.1:5001>**. Para encerrar o servidor, volte ao terminal e pressione `Ctrl+C`.

---

## 5. O que observar no painel do MLflow

| Experimento no menu lateral | Principais métricas | O que olhar dentro de cada run |
| :--- | :--- | :--- |
| **`01_clusterizacao_pilares`** | `silhouette`, `davies_bouldin`, `calinski_harabasz` | Comparação entre `kmeans`, `gmm` e valores de `k` (com apoio das tabelas de perfis em `reports/clusterizacao/`). |
| **`02_assertividade_externa_risco`** | `roc_auc`, `pr_auc`, `recall_top20pct` | Aba **Artifacts**: `roc_curve.png`, `pr_curve.png`, `confusion_matrix.png` e `feature_importance.png`. |
| **`03_rf_explicativo_clusters`** | `f1_macro`, `balanced_accuracy`, `roc_auc_ovr`, `log_loss`, `overfit_gap` | Run com tag `best_model = true`, aba **Artifacts** (`shap_summary.png`, `confusion_matrix.png`, `cluster_metadata.json`) e aba **Models** (`poa_ciclovias_clusters_rf`). |
