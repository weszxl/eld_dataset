"""Experimento 2 (MLflow) — Validação de assertividade externa sem data leakage.

Avalia se as variáveis urbanas estruturais (sem usar colunas de acidentes em X)
conseguem prever onde ocorrem focos reais de gravidade de acidentes com ciclistas
em bairros inteiros nunca vistos durante o treino (StratifiedGroupKFold).

Uso:
    .venv/bin/python -m src.ml.eval_assertividade
    .venv/bin/mlflow ui --backend-store-uri sqlite:///mlflow.db
"""

from __future__ import annotations

import tempfile
from pathlib import Path

import matplotlib
import numpy as np
import pandas as pd
from scipy.stats import spearmanr
from sklearn.compose import ColumnTransformer
from sklearn.ensemble import (
    GradientBoostingClassifier,
    RandomForestClassifier,
    RandomForestRegressor,
)
from sklearn.impute import SimpleImputer
from sklearn.linear_model import LogisticRegression
from sklearn.metrics import (
    ConfusionMatrixDisplay,
    PrecisionRecallDisplay,
    RocCurveDisplay,
    average_precision_score,
    f1_score,
    mean_absolute_error,
    precision_score,
    r2_score,
    recall_score,
    roc_auc_score,
    root_mean_squared_error,
)
from sklearn.model_selection import GroupKFold, StratifiedGroupKFold
from sklearn.pipeline import Pipeline
from sklearn.preprocessing import FunctionTransformer, StandardScaler

matplotlib.use("Agg")
import matplotlib.pyplot as plt

ROOT = Path(__file__).resolve().parents[2]
GOLD_CSV = ROOT / "data" / "4_gold" / "dataset_zonas_poa.csv"
TRACKING_URI = f"sqlite:///{ROOT / 'mlflow.db'}"
EXPERIMENT_NAME = "02_assertividade_externa_risco"

# Colunas estritamente proibidas em X (origem do alvo y -> evitam data leakage)
FORBIDDEN_ACCIDENT_COLS = {
    "qtd_acidentes_ciclistas",
    "indice_gravidade_total",
    "qtd_feridos_ciclistas",
    "qtd_fatais_ciclistas",
}

# Features estruturais (todos os pilares, SEM colunas de acidentes)
FEATURE_COLS: list[str] = [
    # Pilar 1 — Estrutura viária
    "velocidade_media_vias_kmh",
    "densidade_cruzamentos_km2",
    "score_fluxo_motorizado",
    "extensao_viaria_metros",
    # Pilar 2 — Demografia, equidade e acesso
    "densidade_hab_km2",
    "indice_vulnerabilidade_social",
    "pct_idosos",
    "dist_ubs_m",
    "dist_hosp_urg_m",
    "dist_esc_pub_m",
    "n_esc_pub_2km",
    "dist_assist_m",
    # Pilar 3 — Transporte público
    "qtd_paradas_terminais_tp",
    "qtd_terminais_tp",
    # Pilar 4 — Relevo e meio ambiente
    "declividade_media_pct_imputada",
    "pct_area_verde",
    # Pilar 5/6 — Polos, comércio e conectividade
    "qtd_polos_geradores",
    "comercios_por_km2_bairro",
    "km_ciclovias_existentes",
    "distancia_ciclovia_km",
]

LOG1P_COLS: list[str] = [
    "extensao_viaria_metros",
    "densidade_hab_km2",
    "qtd_paradas_terminais_tp",
    "qtd_terminais_tp",
    "qtd_polos_geradores",
    "comercios_por_km2_bairro",
    "distancia_ciclovia_km",
]

HIGH_RISK_THRESHOLD = 2  # >= 2 pontos de gravidade (reincidente ou grave/fatal)
N_SPLITS = 5
RANDOM_STATE = 42


def load_viable_dataset(csv_path: Path = GOLD_CSV) -> pd.DataFrame:
    """Carrega o Dataset Gold filtrando apenas as zonas viáveis para ML (viavel_ml == True)."""
    df = pd.read_csv(csv_path)
    viable = df.loc[df["viavel_ml"].astype(bool)].copy().reset_index(drop=True)
    # Garantia explícita contra vazamento de dados
    overlap = set(FEATURE_COLS) & FORBIDDEN_ACCIDENT_COLS
    if overlap:
        raise ValueError(f"Data leakage detectado! Colunas proibidas em FEATURE_COLS: {overlap}")
    return viable


def build_preprocessor() -> ColumnTransformer:
    """Pipeline sem vazamento: imputação pela mediana + log1p (cauda longa) + escala."""
    other_cols = [c for c in FEATURE_COLS if c not in LOG1P_COLS]

    log_pipe = Pipeline(
        steps=[
            ("imputer", SimpleImputer(strategy="median")),
            ("log1p", FunctionTransformer(np.log1p, feature_names_out="one-to-one")),
            ("scaler", StandardScaler()),
        ]
    )
    num_pipe = Pipeline(
        steps=[
            ("imputer", SimpleImputer(strategy="median")),
            ("scaler", StandardScaler()),
        ]
    )
    return ColumnTransformer(
        transformers=[
            ("log_num", log_pipe, LOG1P_COLS),
            ("num", num_pipe, other_cols),
        ],
        remainder="drop",
    )


def recall_at_top_k(y_true: np.ndarray, y_proba: np.ndarray, frac: float = 0.20) -> float:
    """Fração dos focos reais capturados se priorizarmos apenas o top K% previsto pelo modelo."""
    k = max(1, int(len(y_true) * frac))
    top_idx = np.argsort(y_proba)[::-1][:k]
    total_pos = int(np.sum(y_true))
    return float(np.sum(y_true[top_idx]) / total_pos) if total_pos > 0 else 0.0


def _save_classification_plots(
    out_dir: Path,
    model_name: str,
    y_true: np.ndarray,
    y_proba: np.ndarray,
    y_pred: np.ndarray,
    feature_names: list[str],
    importances: np.ndarray | None,
) -> list[Path]:
    saved: list[Path] = []

    # 1. ROC + Precision-Recall
    fig, axes = plt.subplots(1, 2, figsize=(11, 4.5))
    RocCurveDisplay.from_predictions(y_true, y_proba, ax=axes[0], name=model_name)
    axes[0].plot([0, 1], [0, 1], "k--", alpha=0.4)
    axes[0].set_title("Curva ROC (Out-of-Fold por Bairro)")
    PrecisionRecallDisplay.from_predictions(y_true, y_proba, ax=axes[1], name=model_name)
    axes[1].set_title("Curva Precision-Recall (Out-of-Fold)")
    plt.tight_layout()
    roc_path = out_dir / f"roc_pr_{model_name}.png"
    fig.savefig(roc_path, dpi=140)
    plt.close(fig)
    saved.append(roc_path)

    # 2. Matriz de Confusão
    fig, ax = plt.subplots(figsize=(5, 4.5))
    ConfusionMatrixDisplay.from_predictions(
        y_true,
        y_pred,
        display_labels=["Baixo Risco (0)", "Alto Risco (1)"],
        cmap="Blues",
        ax=ax,
    )
    ax.set_title(f"Matriz de Confusão — {model_name}")
    plt.tight_layout()
    cm_path = out_dir / f"confusion_matrix_{model_name}.png"
    fig.savefig(cm_path, dpi=140)
    plt.close(fig)
    saved.append(cm_path)

    # 3. Feature Importance (Top 12)
    if importances is not None:
        order = np.argsort(importances)[-12:]
        fig, ax = plt.subplots(figsize=(7.5, 5))
        ax.barh([feature_names[i] for i in order], importances[order], color="#2563eb")
        ax.set_title(f"Top 12 Features — {model_name}")
        ax.set_xlabel("Importância relativa (ou |coeficiente|)")
        plt.tight_layout()
        fi_path = out_dir / f"feature_importance_{model_name}.png"
        fig.savefig(fi_path, dpi=140)
        plt.close(fig)
        saved.append(fi_path)

    return saved


def evaluate_classifiers(df: pd.DataFrame) -> dict[str, dict[str, float]]:
    """Roda benchmark de classificação com StratifiedGroupKFold por bairro e loga no MLflow."""
    import mlflow
    import mlflow.sklearn

    X = df[FEATURE_COLS]
    y = (df["indice_gravidade_total"] >= HIGH_RISK_THRESHOLD).astype(int).to_numpy()
    groups = df["bairro_referencia"].to_numpy()

    cv = StratifiedGroupKFold(n_splits=N_SPLITS)
    feature_names_ordered = LOG1P_COLS + [c for c in FEATURE_COLS if c not in LOG1P_COLS]

    candidates = {
        "LogisticRegression": LogisticRegression(
            max_iter=1000, class_weight="balanced", C=0.5, random_state=RANDOM_STATE
        ),
        "RandomForestClassifier": RandomForestClassifier(
            n_estimators=300,
            max_depth=10,
            min_samples_leaf=5,
            class_weight="balanced",
            random_state=RANDOM_STATE,
            n_jobs=-1,
        ),
        "GradientBoostingClassifier": GradientBoostingClassifier(
            n_estimators=200,
            learning_rate=0.05,
            max_depth=3,
            min_samples_leaf=10,
            random_state=RANDOM_STATE,
        ),
    }

    results: dict[str, dict[str, float]] = {}

    for name, estimator in candidates.items():
        oof_proba = np.zeros(len(df), dtype=float)
        fold_aucs: list[float] = []

        for train_idx, test_idx in cv.split(X, y, groups):
            pipe = Pipeline([("prep", build_preprocessor()), ("model", estimator)])
            pipe.fit(X.iloc[train_idx], y[train_idx])
            proba = pipe.predict_proba(X.iloc[test_idx])[:, 1]
            oof_proba[test_idx] = proba
            fold_aucs.append(float(roc_auc_score(y[test_idx], proba)))

        # Threshold padrão 0.50 + threshold ótimo por F1
        oof_pred_05 = (oof_proba >= 0.50).astype(int)
        thresholds = np.linspace(0.15, 0.85, 71)
        f1s = [f1_score(y, (oof_proba >= t).astype(int), zero_division=0) for t in thresholds]
        best_thr = float(thresholds[int(np.argmax(f1s))])
        oof_pred_opt = (oof_proba >= best_thr).astype(int)

        metrics = {
            "roc_auc": round(float(roc_auc_score(y, oof_proba)), 4),
            "roc_auc_fold_std": round(float(np.std(fold_aucs)), 4),
            "pr_auc": round(float(average_precision_score(y, oof_proba)), 4),
            "f1_thr_050": round(float(f1_score(y, oof_pred_05, zero_division=0)), 4),
            "f1_best_thr": round(float(f1_score(y, oof_pred_opt, zero_division=0)), 4),
            "best_threshold": round(best_thr, 3),
            "precision_best_thr": round(
                float(precision_score(y, oof_pred_opt, zero_division=0)), 4
            ),
            "recall_best_thr": round(float(recall_score(y, oof_pred_opt, zero_division=0)), 4),
            "recall_at_top20pct": round(recall_at_top_k(y, oof_proba, frac=0.20), 4),
        }
        results[name] = metrics

        # Ajusta modelo final em todas as zonas viáveis para extrair importâncias e salvar no MLflow
        final_pipe = Pipeline([("prep", build_preprocessor()), ("model", estimator)])
        final_pipe.fit(X, y)
        fitted_model = final_pipe.named_steps["model"]
        if hasattr(fitted_model, "feature_importances_"):
            importances = np.asarray(fitted_model.feature_importances_, dtype=float)
        elif hasattr(fitted_model, "coef_"):
            importances = np.abs(np.asarray(fitted_model.coef_[0], dtype=float))
        else:
            importances = None

        # Converte para float64 no input_example para evitar warning de schema com inteiros/NaN
        X_float = X.astype("float64")
        ds_df = X_float.copy()
        ds_df["zona_alto_risco"] = y
        mlflow_dataset = mlflow.data.from_pandas(
            ds_df,
            source=str(GOLD_CSV),
            name="dataset_zonas_poa_viavel",
            targets="zona_alto_risco",
        )

        # Registra o modelo principal (RandomForestClassifier) no Model Registry do MLflow
        registry_name = (
            "poa_ciclovias_risco_rf" if name == "RandomForestClassifier" else None
        )

        with mlflow.start_run(run_name=f"clf_{name}"):
            mlflow.log_input(mlflow_dataset, context="training")
            mlflow.log_params(
                {
                    "task": "classification",
                    "model_name": name,
                    "cv_strategy": f"StratifiedGroupKFold({N_SPLITS})_by_bairro",
                    "target": f"indice_gravidade_total >= {HIGH_RISK_THRESHOLD}",
                    "n_samples": len(df),
                    "n_features": len(FEATURE_COLS),
                    "positive_rate": round(float(y.mean()), 4),
                }
            )
            mlflow.log_metrics(metrics)
            mlflow.sklearn.log_model(
                sk_model=final_pipe,
                artifact_path="model",
                serialization_format="cloudpickle",
                input_example=X_float.head(3),
                registered_model_name=registry_name,
            )

            with tempfile.TemporaryDirectory() as tmp:
                plot_paths = _save_classification_plots(
                    Path(tmp),
                    name,
                    y,
                    oof_proba,
                    oof_pred_opt,
                    feature_names_ordered,
                    importances,
                )
                for p in plot_paths:
                    mlflow.log_artifact(str(p), artifact_path="plots")

    return results


def evaluate_regressor(df: pd.DataFrame) -> dict[str, float]:
    """Benchmark complementar de regressão (y = log1p(indice_gravidade_total)) no MLflow."""
    import mlflow
    import mlflow.sklearn

    X = df[FEATURE_COLS]
    y_log = np.log1p(df["indice_gravidade_total"].to_numpy(dtype=float))
    groups = df["bairro_referencia"].to_numpy()

    cv = GroupKFold(n_splits=N_SPLITS)
    reg = RandomForestRegressor(
        n_estimators=300,
        max_depth=10,
        min_samples_leaf=5,
        random_state=RANDOM_STATE,
        n_jobs=-1,
    )

    oof_pred = np.zeros(len(df), dtype=float)
    for train_idx, test_idx in cv.split(X, y_log, groups):
        pipe = Pipeline([("prep", build_preprocessor()), ("model", reg)])
        pipe.fit(X.iloc[train_idx], y_log[train_idx])
        oof_pred[test_idx] = pipe.predict(X.iloc[test_idx])

    rho = float(spearmanr(y_log, oof_pred).statistic)
    metrics = {
        "rmse_log": round(float(root_mean_squared_error(y_log, oof_pred)), 4),
        "mae_log": round(float(mean_absolute_error(y_log, oof_pred)), 4),
        "r2_log": round(float(r2_score(y_log, oof_pred)), 4),
        "spearman_rho": round(rho, 4),
    }

    final_pipe = Pipeline([("prep", build_preprocessor()), ("model", reg)])
    final_pipe.fit(X, y_log)

    X_float = X.astype("float64")
    ds_df = X_float.copy()
    ds_df["log1p_indice_gravidade"] = y_log
    mlflow_dataset = mlflow.data.from_pandas(
        ds_df,
        source=str(GOLD_CSV),
        name="dataset_zonas_poa_viavel",
        targets="log1p_indice_gravidade",
    )

    with mlflow.start_run(run_name="reg_RandomForestRegressor"):
        mlflow.log_input(mlflow_dataset, context="training")
        mlflow.log_params(
            {
                "task": "regression",
                "model_name": "RandomForestRegressor",
                "cv_strategy": f"GroupKFold({N_SPLITS})_by_bairro",
                "target": "log1p(indice_gravidade_total)",
                "n_samples": len(df),
                "n_features": len(FEATURE_COLS),
            }
        )
        mlflow.log_metrics(metrics)
        mlflow.sklearn.log_model(
            sk_model=final_pipe,
            artifact_path="model",
            serialization_format="cloudpickle",
            input_example=X_float.head(3),
        )

    return metrics


def main() -> None:
    import mlflow

    mlflow.set_tracking_uri(TRACKING_URI)
    mlflow.set_experiment(EXPERIMENT_NAME)

    df = load_viable_dataset()
    print(f"Dataset carregado: {len(df)} zonas viáveis | {len(FEATURE_COLS)} features (sem acidentes)")
    print(f"Tracking MLflow : {TRACKING_URI} | Experimento: {EXPERIMENT_NAME}\n")

    clf_results = evaluate_classifiers(df)
    print("=== RESULTADOS DE CLASSIFICAÇÃO (StratifiedGroupKFold por Bairro) ===")
    res_df = pd.DataFrame(clf_results).T
    print(res_df.to_string())

    reg_results = evaluate_regressor(df)
    print("\n=== RESULTADO DE REGRESSÃO (GroupKFold por Bairro) ===")
    for k, v in reg_results.items():
        print(f"  {k:<15}: {v}")

    print("\nPara abrir a interface visual do MLflow:")
    print("  .venv/bin/mlflow ui --backend-store-uri sqlite:///mlflow.db")


if __name__ == "__main__":
    main()
