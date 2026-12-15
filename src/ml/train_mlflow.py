"""Experimento 3 (MLflow) — Random Forest explicativo sobre os clusters urbanos de POA.

Treina um RandomForestClassifier (y = cluster_id) sobre as 2.249 zonas viáveis com
as 18 features sem redundância da EDA Gold v2, avaliando hiperparâmetros via
StratifiedKFold(5), registrando métricas/artefatos no MLflow e gerando explicabilidade
global com Feature Importance e SHAP (TreeExplainer).

Uso:
    .venv/bin/python -m src.ml.train_mlflow --audit-only
    .venv/bin/python -m src.ml.train_mlflow
    .venv/bin/mlflow ui --backend-store-uri sqlite:///mlflow.db
"""

from __future__ import annotations

import argparse
import json
import logging
import tempfile
from dataclasses import dataclass
from pathlib import Path

import matplotlib
import numpy as np
import pandas as pd
from sklearn.compose import ColumnTransformer
from sklearn.ensemble import RandomForestClassifier
from sklearn.impute import SimpleImputer
from sklearn.metrics import (
    ConfusionMatrixDisplay,
    balanced_accuracy_score,
    f1_score,
    log_loss,
    roc_auc_score,
)
from sklearn.model_selection import StratifiedKFold
from sklearn.pipeline import Pipeline
from sklearn.preprocessing import FunctionTransformer, StandardScaler

matplotlib.use("Agg")
import matplotlib.pyplot as plt

logger = logging.getLogger(__name__)

ROOT = Path(__file__).resolve().parents[2]
GOLD_CSV = ROOT / "data" / "4_gold" / "dataset_zonas_poa.csv"
CLUSTERS_CSV = ROOT / "data" / "4_gold" / "zonas_clusterizadas.csv"
TRACKING_URI = f"sqlite:///{ROOT / 'mlflow.db'}"
EXPERIMENT_NAME = "03_rf_explicativo_clusters"
REGISTERED_MODEL_NAME = "poa_ciclovias_clusters_rf"
N_SPLITS = 5
RANDOM_STATE = 42

# Lista oficial de 18 features sem redundância (|Spearman rho| <= 0.82) fechada em
# notebooks/ml_experiments/01_eda_gold.ipynb após imputação IDW da declividade.
SELECTED_FEATURES: list[str] = [
    # Pilar 1 — Segurança viária
    "indice_gravidade_total",
    "velocidade_media_vias_kmh",
    "densidade_cruzamentos_km2",
    "score_fluxo_motorizado",
    # Pilar 2 — Acesso e inclusão social
    "densidade_hab_km2",
    "indice_vulnerabilidade_social",
    "pct_idosos",
    "dist_ubs_m",
    "dist_hosp_urg_m",
    "n_esc_pub_2km",
    "dist_assist_m",
    # Pilar 3 — Transporte público
    "qtd_paradas_terminais_tp",
    # Pilar 4 — Relevo e meio ambiente
    "declividade_media_pct_imputada",
    "pct_area_verde",
    # Pilar 5/6 — Polos geradores, comércio e conectividade cicloviária
    "qtd_polos_geradores",
    "comercios_por_km2_bairro",
    "km_ciclovias_existentes",
    "distancia_ciclovia_km",
]

# Subconjunto com assimetria |skew| > 1.0 identificado na EDA Gold v2
LOG1P_FEATURES: list[str] = [
    "indice_gravidade_total",
    "velocidade_media_vias_kmh",
    "densidade_cruzamentos_km2",
    "densidade_hab_km2",
    "dist_ubs_m",
    "dist_hosp_urg_m",
    "dist_assist_m",
    "qtd_paradas_terminais_tp",
    "pct_area_verde",
    "qtd_polos_geradores",
    "comercios_por_km2_bairro",
    "km_ciclovias_existentes",
    "distancia_ciclovia_km",
]

OTHER_FEATURES: list[str] = [c for c in SELECTED_FEATURES if c not in LOG1P_FEATURES]

PRIORITY_PROFILE_PREFIXES: tuple[str, ...] = ("Crítica", "Alto Risco")

TUNING_GRID: list[dict[str, object]] = [
    {
        "n_estimators": 300,
        "max_depth": max_depth,
        "min_samples_leaf": min_leaf,
        "class_weight": cw,
    }
    for max_depth in (6, 10, 14)
    for min_leaf in (3, 8)
    for cw in ("balanced", None)
]


@dataclass(frozen=True)
class ClusterAuditResult:
    """Resumo auditado dos clusters encontrados e IDs prioritários."""

    cluster_to_profile: dict[int, str]
    priority_cluster_ids: list[int]
    summary: pd.DataFrame
    warnings: list[str]


def get_feature_names_ordered() -> list[str]:
    """Retorna os nomes das features na ordem exata emitida pelo ColumnTransformer."""
    return LOG1P_FEATURES + OTHER_FEATURES


def load_clustered_viable_data(
    gold_csv: Path = GOLD_CSV,
    clusters_csv: Path = CLUSTERS_CSV,
) -> pd.DataFrame:
    """Carrega Gold v2 + clusters por id_zona, filtrando exclusivamente viavel_ml == True."""
    gold = pd.read_csv(gold_csv)
    clusters = pd.read_csv(clusters_csv)

    viable = gold.loc[gold["viavel_ml"].astype(bool)].copy().reset_index(drop=True)
    merged = viable.merge(
        clusters[["id_zona", "kde_acidentes", "is_hotspot_acidentes", "cluster_id", "perfil_zona"]],
        on="id_zona",
        how="inner",
        validate="one_to_one",
    )

    if len(merged) != len(viable):
        raise ValueError(
            f"Desalinhamento no merge Gold x Clusters: viáveis={len(viable)}, merged={len(merged)}"
        )

    if (merged["cluster_id"] < 0).any():
        raise ValueError("Existem zonas viavel_ml com cluster_id < 0 (ruído/inválido).")

    # NaN em score_fluxo_motorizado ocorre onde só existem caminhos sem via motorizada -> 0.0
    merged["score_fluxo_motorizado"] = merged["score_fluxo_motorizado"].fillna(0.0)
    return merged


def audit_clusters_and_identify_priority(df: pd.DataFrame) -> ClusterAuditResult:
    """Mapeia cluster_id -> perfil_zona dinamicamente e aplica guardas de sanidade urbana."""
    pairs = df[["cluster_id", "perfil_zona"]].drop_duplicates()
    if pairs["cluster_id"].nunique() != len(pairs):
        raise ValueError("Um mesmo cluster_id está associado a múltiplos valores de perfil_zona.")

    cluster_to_profile: dict[int, str] = {
        int(row.cluster_id): str(row.perfil_zona)
        for row in pairs.sort_values("cluster_id").itertuples(index=False)
    }

    summary = (
        df.groupby(["cluster_id", "perfil_zona"], as_index=False)
        .agg(
            n_zonas=("id_zona", "size"),
            pct_rural=("is_rural", lambda s: round(100.0 * float(s.mean()), 1)),
            pop_media=("populacao_total", "mean"),
            grav_media=("indice_gravidade_total", "mean"),
            vuln_media=("indice_vulnerabilidade_social", "mean"),
            dist_ciclo_km=("distancia_ciclovia_km", "mean"),
            decliv_imp=("declividade_media_pct_imputada", "mean"),
        )
        .sort_values("cluster_id")
        .reset_index(drop=True)
    )
    for col in ("pop_media", "grav_media", "vuln_media", "dist_ciclo_km", "decliv_imp"):
        summary[col] = summary[col].round(2)

    priority_ids = [
        cid
        for cid, perfil in cluster_to_profile.items()
        if any(perfil.startswith(prefix) for prefix in PRIORITY_PROFILE_PREFIXES)
    ]
    if not priority_ids:
        raise ValueError(
            f"Nenhum cluster prioritário encontrado com prefixos {PRIORITY_PROFILE_PREFIXES}. "
            f"Perfis encontrados: {cluster_to_profile}"
        )

    warnings: list[str] = []
    for row in summary.itertuples(index=False):
        if row.cluster_id in priority_ids and (row.pct_rural > 20.0 or row.pop_media < 150.0):
            warnings.append(
                f"ALERTA CRÍTICO: Cluster {row.cluster_id} ('{row.perfil_zona}') possui "
                f"pct_rural={row.pct_rural}% e pop_media={row.pop_media} — possível contaminação "
                "pelo bug rural em nomear_perfis()."
            )

    non_prio = summary.loc[~summary["cluster_id"].isin(priority_ids)]
    rural_mod = non_prio.loc[
        (non_prio["pct_rural"] > 20.0) & (non_prio["perfil_zona"].str.startswith("Moderada"))
    ]
    if not rural_mod.empty:
        cids = rural_mod["cluster_id"].tolist()
        warnings.append(
            f"Aviso v1 conhecido: cluster(es) {cids} com perfil rural recebeu(ram) 'Moderada' "
            "devido à alta distância até ciclovias (sem impactar os clusters prioritários)."
        )

    return ClusterAuditResult(
        cluster_to_profile=cluster_to_profile,
        priority_cluster_ids=sorted(priority_ids),
        summary=summary,
        warnings=warnings,
    )


def build_preprocessor() -> ColumnTransformer:
    """Cria ColumnTransformer sem vazamento: mediana por fold + log1p + StandardScaler."""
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
            ("log_num", log_pipe, LOG1P_FEATURES),
            ("num", num_pipe, OTHER_FEATURES),
        ],
        remainder="drop",
    )


def build_rf_pipeline(
    n_estimators: int = 300,
    max_depth: int = 10,
    min_samples_leaf: int = 5,
    class_weight: str | None = "balanced",
    random_state: int = RANDOM_STATE,
) -> Pipeline:
    """Encapsula pré-processador e RandomForestClassifier em um único Pipeline."""
    clf = RandomForestClassifier(
        n_estimators=n_estimators,
        max_depth=max_depth,
        min_samples_leaf=min_samples_leaf,
        class_weight=class_weight,
        random_state=random_state,
        n_jobs=-1,
    )
    return Pipeline(steps=[("prep", build_preprocessor()), ("model", clf)])


def extract_priority_shap_values(
    raw_shap_values: np.ndarray | list[np.ndarray],
    model_classes: np.ndarray,
    priority_cluster_ids: list[int],
) -> np.ndarray:
    """Soma os valores SHAP das classes prioritárias em formato (n_amostras, n_features).

    Compatível com SHAP >= 0.45 (array 3D: amostras x features x classes) e versões
    anteriores (lista de arrays 2D por classe).
    """
    class_list = [int(c) for c in model_classes]
    priority_indices = [class_list.index(cid) for cid in priority_cluster_ids if cid in class_list]
    if not priority_indices:
        raise ValueError(
            f"Clusters prioritários {priority_cluster_ids} ausentes nas classes {class_list}."
        )

    if isinstance(raw_shap_values, list):
        stacked = np.stack([np.asarray(raw_shap_values[i], dtype=float) for i in priority_indices])
        return stacked.sum(axis=0)

    arr = np.asarray(raw_shap_values, dtype=float)
    if arr.ndim != 3:
        raise ValueError(f"Esperado array SHAP 3D para multiclasse; recebido shape={arr.shape}.")
    return arr[:, :, priority_indices].sum(axis=2)


def _save_best_model_artifacts(
    out_dir: Path,
    final_pipe: Pipeline,
    X: pd.DataFrame,
    y: np.ndarray,
    oof_pred: np.ndarray,
    audit: ClusterAuditResult,
) -> list[Path]:
    """Gera matriz de confusão, Feature Importance, SHAP summary e metadados JSON."""
    import shap

    saved: list[Path] = []
    labels = sorted(audit.cluster_to_profile.keys())
    display_labels = [f"{cid}: {audit.cluster_to_profile[cid][:22]}" for cid in labels]

    # 1. Matriz de Confusão OOF
    fig, ax = plt.subplots(figsize=(7.5, 6))
    ConfusionMatrixDisplay.from_predictions(
        y,
        oof_pred,
        labels=labels,
        display_labels=display_labels,
        cmap="Blues",
        xticks_rotation=25,
        ax=ax,
    )
    ax.set_title("Matriz de Confusão OOF — RandomForestClassifier (StratifiedKFold)")
    plt.tight_layout()
    cm_path = out_dir / "confusion_matrix_oof.png"
    fig.savefig(cm_path, dpi=140)
    plt.close(fig)
    saved.append(cm_path)

    # 2. Feature Importance global
    feature_names = get_feature_names_ordered()
    rf_model = final_pipe.named_steps["model"]
    importances = np.asarray(rf_model.feature_importances_, dtype=float)
    order = np.argsort(importances)[-15:]
    fig, ax = plt.subplots(figsize=(8, 5.5))
    ax.barh([feature_names[i] for i in order], importances[order], color="#1d4ed8")
    ax.set_title("Top 15 Features — RandomForestClassifier (Clusters POA)")
    ax.set_xlabel("Importância relativa (Gini)")
    plt.tight_layout()
    fi_path = out_dir / "feature_importance_rf.png"
    fig.savefig(fi_path, dpi=140)
    plt.close(fig)
    saved.append(fi_path)

    # 3. SHAP summary plot para a soma das classes prioritárias
    X_trans = final_pipe.named_steps["prep"].transform(X)
    explainer = shap.TreeExplainer(rf_model)
    raw_sv = explainer.shap_values(X_trans)
    shap_priority = extract_priority_shap_values(
        raw_sv, rf_model.classes_, audit.priority_cluster_ids
    )

    plt.figure(figsize=(9, 6))
    shap.summary_plot(
        shap_priority,
        X_trans,
        feature_names=feature_names,
        max_display=15,
        show=False,
    )
    plt.title("SHAP Summary — Impacto nos Clusters Prioritários")
    plt.tight_layout()
    shap_path = out_dir / "shap_summary_prioritarios.png"
    plt.savefig(shap_path, dpi=140, bbox_inches="tight")
    plt.close()
    saved.append(shap_path)

    # 4. Metadados dos clusters para uso determinístico em predict.py
    meta_path = out_dir / "cluster_metadata.json"
    meta_payload = {
        "cluster_to_profile": {str(k): v for k, v in audit.cluster_to_profile.items()},
        "priority_cluster_ids": audit.priority_cluster_ids,
        "selected_features": SELECTED_FEATURES,
        "ordered_features": feature_names,
    }
    meta_path.write_text(json.dumps(meta_payload, ensure_ascii=False, indent=2), encoding="utf-8")
    saved.append(meta_path)

    return saved


def _evaluate_candidate(
    X: pd.DataFrame,
    y: np.ndarray,
    params: dict[str, object],
    cv: StratifiedKFold,
) -> tuple[dict[str, float], np.ndarray]:
    """Executa StratifiedKFold(5) para uma combinação de hiperparâmetros."""
    oof_proba = np.zeros((len(X), len(np.unique(y))), dtype=float)
    train_f1s: list[float] = []
    classes = np.sort(np.unique(y))

    for train_idx, test_idx in cv.split(X, y):
        pipe = build_rf_pipeline(**params)
        pipe.fit(X.iloc[train_idx], y[train_idx])

        train_pred = pipe.predict(X.iloc[train_idx])
        train_f1s.append(float(f1_score(y[train_idx], train_pred, average="macro")))
        oof_proba[test_idx] = pipe.predict_proba(X.iloc[test_idx])

    oof_pred = classes[np.argmax(oof_proba, axis=1)]
    f1_oof = float(f1_score(y, oof_pred, average="macro"))
    train_f1_mean = float(np.mean(train_f1s))

    metrics = {
        "f1_macro": round(f1_oof, 4),
        "balanced_accuracy": round(float(balanced_accuracy_score(y, oof_pred)), 4),
        "roc_auc_ovr": round(
            float(roc_auc_score(y, oof_proba, multi_class="ovr", average="macro")), 4
        ),
        "log_loss": round(float(log_loss(y, oof_proba, labels=classes)), 4),
        "train_f1_macro": round(train_f1_mean, 4),
        "overfit_gap": round(train_f1_mean - f1_oof, 4),
    }
    return metrics, oof_pred


def train_and_log_mlflow(
    df: pd.DataFrame,
    audit: ClusterAuditResult,
) -> tuple[pd.DataFrame, str]:
    """Executa o Experimento 3 no MLflow e registra o melhor modelo + SHAP."""
    import mlflow
    import mlflow.sklearn
    from mlflow.exceptions import MlflowException

    mlflow.set_tracking_uri(TRACKING_URI)
    exp = mlflow.set_experiment(EXPERIMENT_NAME)
    try:
        mlflow.MlflowClient().set_experiment_tag(
            exp.experiment_id,
            "mlflow.note.content",
            (
                "Experimento 3 — Random Forest explicativo sobre cluster_id "
                "(StratifiedKFold, f1_macro, roc_auc_ovr e SHAP)."
            ),
        )
    except MlflowException as exc:
        logger.warning("Não foi possível registrar nota do experimento: %s", exc)

    X = df[SELECTED_FEATURES]
    y = df["cluster_id"].to_numpy(dtype=int)
    cv = StratifiedKFold(n_splits=N_SPLITS, shuffle=True, random_state=RANDOM_STATE)

    X_float = X.astype("float64")
    ds_df = X_float.copy()
    ds_df["cluster_id"] = y
    mlflow_dataset = mlflow.data.from_pandas(
        ds_df,
        source=str(GOLD_CSV),
        name="dataset_zonas_poa_clusters_v2",
        targets="cluster_id",
    )

    records: list[dict[str, object]] = []
    oof_preds_by_run: dict[str, np.ndarray] = {}

    for params in TUNING_GRID:
        metrics, oof_pred = _evaluate_candidate(X, y, params, cv)
        cw_label = str(params["class_weight"]) if params["class_weight"] else "none"
        run_name = f"rf_d{params['max_depth']}_leaf{params['min_samples_leaf']}_cw-{cw_label}"

        with mlflow.start_run(run_name=run_name) as run:
            mlflow.log_input(mlflow_dataset, context="training")
            mlflow.set_tags(
                {
                    "gold_version": "v2_idw",
                    "clusters_version": "v2",
                    "priority_cluster_ids": json.dumps(audit.priority_cluster_ids),
                    "cluster_to_profile": json.dumps(
                        {str(k): v for k, v in audit.cluster_to_profile.items()},
                        ensure_ascii=False,
                    ),
                }
            )
            mlflow.log_params(
                {
                    "model_name": "RandomForestClassifier",
                    "cv_strategy": f"StratifiedKFold({N_SPLITS})",
                    "n_samples": len(df),
                    "n_features": len(SELECTED_FEATURES),
                    "scaler": "StandardScaler",
                    **{k: str(v) if v is None else v for k, v in params.items()},
                }
            )
            mlflow.log_metrics(metrics)

            run_id = run.info.run_id
            oof_preds_by_run[run_id] = oof_pred
            records.append({"run_id": run_id, "run_name": run_name, **params, **metrics})

    results_df = (
        pd.DataFrame(records)
        .sort_values(by=["f1_macro", "log_loss"], ascending=[False, True])
        .reset_index(drop=True)
    )

    best_row = results_df.iloc[0]
    best_run_id = str(best_row["run_id"])
    best_params = {
        "n_estimators": int(best_row["n_estimators"]),
        "max_depth": int(best_row["max_depth"]),
        "min_samples_leaf": int(best_row["min_samples_leaf"]),
        "class_weight": None if pd.isna(best_row["class_weight"]) else str(best_row["class_weight"]),
    }

    # Treina o Pipeline vencedor em todas as 2.249 zonas e anexa modelo + gráficos à melhor run
    final_pipe = build_rf_pipeline(**best_params)
    final_pipe.fit(X, y)

    with mlflow.start_run(run_id=best_run_id):
        mlflow.set_tag("best_model", "true")
        mlflow.sklearn.log_model(
            sk_model=final_pipe,
            artifact_path="model",
            serialization_format="cloudpickle",
            input_example=X_float.head(3),
            registered_model_name=REGISTERED_MODEL_NAME,
        )
        with tempfile.TemporaryDirectory() as tmp:
            artifacts = _save_best_model_artifacts(
                Path(tmp),
                final_pipe,
                X,
                y,
                oof_preds_by_run[best_run_id],
                audit,
            )
            for path in artifacts:
                subpath = None if path.suffix == ".json" else "plots"
                mlflow.log_artifact(str(path), artifact_path=subpath)

    return results_df, best_run_id


def run_audit() -> tuple[pd.DataFrame, ClusterAuditResult]:
    """Executa carga, auditoria dos clusters e verificação do pré-processador."""
    df = load_clustered_viable_data()
    audit = audit_clusters_and_identify_priority(df)

    prep = build_preprocessor()
    X_t = prep.fit_transform(df[SELECTED_FEATURES])
    if np.isnan(X_t).any() or np.isinf(X_t).any():
        raise ValueError("Matriz pré-processada contém NaN ou Inf.")

    print(f"Zonas viáveis carregadas : {len(df)} | Features selecionadas: {len(SELECTED_FEATURES)}")
    print(f"Clusters prioritários    : {audit.priority_cluster_ids}")
    for cid, perfil in audit.cluster_to_profile.items():
        tag = " [PRIORITÁRIO]" if cid in audit.priority_cluster_ids else ""
        print(f"  cluster_id={cid} -> {perfil}{tag}")

    print("\n=== AUDITORIA DOS CLUSTERS SOBRE GOLD v2 ===")
    print(audit.summary.to_string(index=False))

    if audit.warnings:
        print("\n=== ALERTAS DE AUDITORIA ===")
        for w in audit.warnings:
            print(f"- {w}")

    print(
        f"\nPré-processador verificado: shape={X_t.shape}, "
        f"NaN={int(np.isnan(X_t).sum())}, Inf={int(np.isinf(X_t).sum())}"
    )
    return df, audit


def main() -> None:
    parser = argparse.ArgumentParser(
        description="Experimento 3 (MLflow): Random Forest explicativo sobre clusters de POA"
    )
    parser.add_argument(
        "--audit-only",
        action="store_true",
        help="Executa apenas a carga, auditoria de clusters e validação do pré-processador.",
    )
    args = parser.parse_args()

    df, audit = run_audit()
    if args.audit_only:
        return

    print(f"\nIniciando tuning no MLflow ({TRACKING_URI} | {EXPERIMENT_NAME})...")
    results_df, best_run_id = train_and_log_mlflow(df, audit)

    cols = [
        "run_name",
        "f1_macro",
        "balanced_accuracy",
        "roc_auc_ovr",
        "log_loss",
        "overfit_gap",
    ]
    print("\n=== RESULTADOS STRATIFIED K-FOLD (5 FOLDS) ===")
    print(results_df[cols].to_string(index=False))
    print(f"\nMelhor run registrada : {best_run_id} (modelo: {REGISTERED_MODEL_NAME})")
    print("Para abrir a interface do MLflow:")
    print("  .venv/bin/mlflow ui --backend-store-uri sqlite:///mlflow.db")


if __name__ == "__main__":
    main()
