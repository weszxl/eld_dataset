"""Inferência, ranking de prioridade e explicabilidade SHAP local (Pessoa 4).

Carrega o modelo vencedor do Experimento 3 no MLflow (03_rf_explicativo_clusters),
gera probabilidades dos clusters prioritários, calcula score_prioridade (0-100),
extrai os top 3 motivos positivos por hexágono via SHAP TreeExplainer, reinsere as
917 zonas inviáveis e exporta o GeoJSON final (EPSG:4326) para a Dupla 3 (Web).

Uso:
    .venv/bin/python -m src.ml.predict
"""

from __future__ import annotations

import json
import tempfile
from pathlib import Path

import geopandas as gpd
import numpy as np
import pandas as pd

from src.ml.train_mlflow import (
    CLUSTERS_CSV,
    EXPERIMENT_NAME,
    ROOT,
    SELECTED_FEATURES,
    TRACKING_URI,
    extract_priority_shap_values,
    get_feature_names_ordered,
)

GOLD_GPKG = ROOT / "data" / "4_gold" / "dataset_zonas_poa.gpkg"
OUT_GOLD_GEOJSON = ROOT / "data" / "4_gold" / "mapa_prioridade_poa.geojson"
OUT_WEB_GEOJSON = ROOT / "web" / "public" / "data" / "mapa_prioridade_poa.geojson"
CRS_WEB = "EPSG:4326"


def load_best_mlflow_bundle(
    tracking_uri: str = TRACKING_URI,
    experiment_name: str = EXPERIMENT_NAME,
) -> tuple[object, dict[str, object], str]:
    """Carrega o Pipeline vencedor e os metadados de clusters do MLflow."""
    import mlflow
    import mlflow.sklearn
    from mlflow.tracking import MlflowClient

    mlflow.set_tracking_uri(tracking_uri)
    client = MlflowClient(tracking_uri=tracking_uri)
    exp = client.get_experiment_by_name(experiment_name)
    if exp is None:
        raise RuntimeError(
            f"Experimento '{experiment_name}' não encontrado em {tracking_uri}. "
            "Execute 'python -m src.ml.train_mlflow' primeiro."
        )

    runs = client.search_runs(
        experiment_ids=[exp.experiment_id],
        filter_string="tags.best_model = 'true'",
        order_by=["attribute.start_time DESC"],
        max_results=1,
    )
    if not runs:
        raise RuntimeError(
            f"Nenhuma run marcada com best_model='true' em '{experiment_name}'."
        )

    best_run_id = runs[0].info.run_id
    model = mlflow.sklearn.load_model(f"runs:/{best_run_id}/model")
    with tempfile.TemporaryDirectory() as tmp:
        meta_path = Path(client.download_artifacts(best_run_id, "cluster_metadata.json", tmp))
        metadata = json.loads(meta_path.read_text(encoding="utf-8"))

    return model, metadata, best_run_id


def compute_priority_scores(
    viable_df: pd.DataFrame,
    prob_priority: np.ndarray,
) -> np.ndarray:
    """Combina probabilidade do RF (55%), risco viário real (25%) e déficit/demanda (20%).

    Equilibra eixos críticos de acidentes com bairros periféricos vulneráveis sem ciclovia.
    Satura a distância até ciclovia em 2,0 km e pondera pela densidade populacional para
    evitar que áreas rurais desabitadas a > 6 km de ciclovias furem a fila no ranking.
    """
    km_ciclo = viable_df["km_ciclovias_existentes"].to_numpy(dtype=float)
    dist_km = viable_df["distancia_ciclovia_km"].to_numpy(dtype=float)
    grav_log = np.log1p(viable_df["indice_gravidade_total"].clip(lower=0).to_numpy(dtype=float))
    dens_log = np.log1p(viable_df["densidade_hab_km2"].clip(lower=0).to_numpy(dtype=float))

    max_grav = float(np.max(grav_log)) if len(grav_log) > 0 else 0.0
    risk_norm = grav_log / max_grav if max_grav > 0 else np.zeros(len(viable_df), dtype=float)

    ref_dens = float(np.quantile(dens_log, 0.75)) if len(dens_log) > 0 else 0.0
    demand_factor = np.clip(dens_log / (ref_dens if ref_dens > 0 else 1.0), 0.0, 1.0)

    has_no_lane = np.where(km_ciclo == 0.0, 1.0, 0.35)
    dist_factor = 0.5 + 0.5 * np.clip(dist_km / 2.0, 0.0, 1.0)
    deficit_weighted = has_no_lane * dist_factor * demand_factor

    raw = (
        0.55 * np.asarray(prob_priority, dtype=float)
        + 0.25 * risk_norm
        + 0.20 * deficit_weighted
    )
    raw_min = float(np.min(raw))
    raw_max = float(np.max(raw))
    if raw_max - raw_min <= 1e-12:
        return np.zeros(len(viable_df), dtype=float)

    scaled = ((raw - raw_min) / (raw_max - raw_min)) * 100.0
    return np.round(scaled, 1)


def assign_priority_levels(scores: np.ndarray) -> list[str]:
    """Classifica as zonas viáveis em 4 faixas por quantil (Top 15% = 'Crítica')."""
    if len(scores) == 0:
        return []
    q30, q60, q85 = np.quantile(scores, [0.30, 0.60, 0.85])
    levels: list[str] = []
    for s in scores:
        if s >= q85:
            levels.append("Crítica")
        elif s >= q60:
            levels.append("Alta")
        elif s >= q30:
            levels.append("Média")
        else:
            levels.append("Baixa")
    return levels


def _format_single_reason(feature: str, value: float, medians: dict[str, float]) -> str:
    """Traduz uma feature com contribuição SHAP positiva para português contextual."""
    med = medians.get(feature, 0.0)

    if feature == "indice_gravidade_total":
        return (
            f"Gravidade de acidentes ({int(round(value))} pts)"
            if value > 0
            else "Baixo histórico de sinistros"
        )
    if feature == "velocidade_media_vias_kmh":
        return f"Velocidade viária ({value:.0f} km/h)"
    if feature == "densidade_cruzamentos_km2":
        return "Alta densidade de cruzamentos" if value >= med else "Baixa densidade de cruzamentos"
    if feature == "score_fluxo_motorizado":
        return "Fluxo motorizado intenso" if value >= 2.0 else "Fluxo viário local"
    if feature == "densidade_hab_km2":
        return "Alta densidade populacional" if value >= med else "Densidade demográfica moderada"
    if feature == "indice_vulnerabilidade_social":
        return "Alta vulnerabilidade social" if value >= med else "Baixa vulnerabilidade relativa"
    if feature == "pct_idosos":
        return f"População idosa ({value:.0f}%)"
    if feature == "dist_ubs_m":
        return (
            f"Distante de UBS ({value / 1000:.1f} km)"
            if value > med
            else f"Proximidade de UBS ({value:.0f} m)"
        )
    if feature == "dist_hosp_urg_m":
        return (
            f"Distante de hospital/UPA ({value / 1000:.1f} km)"
            if value > med
            else f"Próximo a hospital/UPA ({value / 1000:.1f} km)"
        )
    if feature == "n_esc_pub_2km":
        return f"{int(round(value))} escolas públicas em 2 km"
    if feature == "dist_assist_m":
        return (
            f"Distante de CRAS/assistência ({value / 1000:.1f} km)"
            if value > med
            else f"Próximo a assistência ({value:.0f} m)"
        )
    if feature == "qtd_paradas_terminais_tp":
        return f"{int(round(value))} paradas/terminais TP"
    if feature == "declividade_media_pct_imputada":
        return f"Relevo suave ({value:.1f}%)" if value <= 4.0 else f"Declividade média ({value:.1f}%)"
    if feature == "pct_area_verde":
        return f"Cobertura verde ({value:.0f}%)"
    if feature == "qtd_polos_geradores":
        return f"{int(round(value))} polos geradores"
    if feature == "comercios_por_km2_bairro":
        return "Alta densidade comercial no bairro" if value >= med else "Baixo comércio no bairro"
    if feature == "km_ciclovias_existentes":
        return "0 km de ciclovia na zona" if value == 0.0 else f"{value:.2f} km de ciclovia local"
    if feature == "distancia_ciclovia_km":
        return f"A {value:.2f} km de ciclovia" if value > 0.0 else "Junto a ciclovia existente"
    return feature


def build_local_reasons(
    viable_df: pd.DataFrame,
    model_pipeline: object,
    priority_cluster_ids: list[int],
    top_n: int = 3,
) -> list[str]:
    """Extrai os top N motivos positivos por hexágono via SHAP TreeExplainer."""
    import shap

    prep = model_pipeline.named_steps["prep"]
    rf_model = model_pipeline.named_steps["model"]
    feature_names = get_feature_names_ordered()

    X_viable = viable_df[SELECTED_FEATURES].copy()
    X_trans = prep.transform(X_viable)

    explainer = shap.TreeExplainer(rf_model)
    raw_sv = explainer.shap_values(X_trans)
    shap_prio = extract_priority_shap_values(raw_sv, rf_model.classes_, priority_cluster_ids)

    medians = {col: float(X_viable[col].median()) for col in feature_names}
    values_matrix = X_viable[feature_names].to_numpy(dtype=float)

    reasons: list[str] = []
    for row_idx in range(len(viable_df)):
        sv_row = shap_prio[row_idx]
        pos_idx = [i for i in np.argsort(sv_row)[::-1] if sv_row[i] > 0.0][:top_n]
        if not pos_idx:
            reasons.append("Perfil urbano dentro da média da cidade")
            continue

        parts = [
            _format_single_reason(
                feature_names[i],
                float(values_matrix[row_idx, i]),
                medians,
            )
            for i in pos_idx
        ]
        reasons.append(", ".join(parts))

    return reasons


def generate_priority_gdf(
    gpkg_path: Path = GOLD_GPKG,
    clusters_csv: Path = CLUSTERS_CSV,
    model_pipeline: object | None = None,
    priority_cluster_ids: list[int] | None = None,
) -> gpd.GeoDataFrame:
    """Gera o GeoDataFrame completo com todas as 3.166 zonas e colunas do Grupo C."""
    if model_pipeline is None or priority_cluster_ids is None:
        loaded_pipe, metadata, best_run_id = load_best_mlflow_bundle()
        model_pipeline = loaded_pipe
        priority_cluster_ids = [int(c) for c in metadata["priority_cluster_ids"]]
        print(f"Modelo carregado do MLflow (run_id={best_run_id}, clusters={priority_cluster_ids})")

    gold_gdf = gpd.read_file(gpkg_path, layer="dataset_zonas_poa")
    clusters_df = pd.read_csv(clusters_csv)

    merged = gold_gdf.merge(
        clusters_df[
            ["id_zona", "kde_acidentes", "is_hotspot_acidentes", "cluster_id", "perfil_zona"]
        ],
        on="id_zona",
        how="left",
        validate="one_to_one",
    )

    viable_mask = merged["viavel_ml"].astype(bool).to_numpy()
    viable_df = merged.loc[viable_mask].copy().reset_index(drop=True)
    viable_df["score_fluxo_motorizado"] = viable_df["score_fluxo_motorizado"].fillna(0.0)

    rf_classes = [int(c) for c in model_pipeline.named_steps["model"].classes_]
    prio_idx = [rf_classes.index(cid) for cid in priority_cluster_ids]

    proba_all = model_pipeline.predict_proba(viable_df[SELECTED_FEATURES])
    prob_prio = np.round(proba_all[:, prio_idx].sum(axis=1), 4)
    scores = compute_priority_scores(viable_df, prob_prio)
    levels = assign_priority_levels(scores)
    reasons = build_local_reasons(viable_df, model_pipeline, priority_cluster_ids)

    # Preenche todas as 3.166 zonas preservando rigorosamente as inviáveis
    merged["is_hotspot_acidentes"] = (
        merged["is_hotspot_acidentes"].fillna(False).astype(bool)
    )
    merged["cluster_id"] = merged["cluster_id"].fillna(-1).astype(int)
    merged["prob_cluster_critico_rf"] = 0.0
    merged["score_prioridade"] = 0.0
    merged["nivel_prioridade"] = np.where(
        merged["inviavel_relevo"].astype(bool),
        "Inviável - Relevo",
        "Sem Malha Viária",
    )
    merged["perfil_zona"] = merged["perfil_zona"].fillna(merged["nivel_prioridade"])
    merged["principais_motivos"] = np.where(
        merged["inviavel_relevo"].astype(bool),
        "Declividade média acima de 8% (inviável para ciclovia)",
        "Sem malha viária ciclável mapeada na zona",
    )

    merged.loc[viable_mask, "prob_cluster_critico_rf"] = prob_prio
    merged.loc[viable_mask, "score_prioridade"] = scores
    merged.loc[viable_mask, "nivel_prioridade"] = levels
    merged.loc[viable_mask, "principais_motivos"] = reasons

    # Remove coluna auxiliar kde_acidentes se não estiver no contrato Grupo A+B+C, ou mantém?
    # Mantém apenas as colunas oficiais (Grupos A + B + Grupo C) + geometry
    if "kde_acidentes" in merged.columns:
        merged = merged.drop(columns=["kde_acidentes"])

    return merged


def export_strict_geojson(gdf: gpd.GeoDataFrame, outputs: list[Path]) -> None:
    """Reprojeta para EPSG:4326 e grava GeoJSON estrito RFC 8259 (sem NaN/Infinity)."""
    gdf_web = gdf.to_crs(CRS_WEB).copy()
    geojson_dict = json.loads(gdf_web.to_json(na="null", drop_id=True))

    # Garante serialização estrita (falha se existir NaN ou Infinity literal)
    payload_text = json.dumps(geojson_dict, ensure_ascii=False, allow_nan=False)

    for out_path in outputs:
        out_path.parent.mkdir(parents=True, exist_ok=True)
        out_path.write_text(payload_text, encoding="utf-8")


def main() -> None:
    gdf_final = generate_priority_gdf()
    outputs = [OUT_GOLD_GEOJSON, OUT_WEB_GEOJSON]
    export_strict_geojson(gdf_final, outputs)

    print("\n=== DISTRIBUIÇÃO FINAL POR NÍVEL DE PRIORIDADE (3.166 ZONAS) ===")
    print(gdf_final["nivel_prioridade"].value_counts().to_string())

    top20 = (
        gdf_final.loc[gdf_final["viavel_ml"].astype(bool)]
        .sort_values(by=["score_prioridade", "prob_cluster_critico_rf"], ascending=False)
        .head(20)
    )
    cols_show = [
        "id_zona",
        "bairro_referencia",
        "nivel_prioridade",
        "score_prioridade",
        "prob_cluster_critico_rf",
        "populacao_total",
        "indice_gravidade_total",
        "km_ciclovias_existentes",
        "principais_motivos",
    ]
    print("\n=== AUDITORIA TOP 20 ZONAS PRIORITÁRIAS ===")
    print(top20[cols_show].to_string(index=False))

    for path in outputs:
        size_mb = path.stat().st_size / (1024 * 1024)
        print(f"\nGeoJSON exportado ({size_mb:.2f} MB): {path}")


if __name__ == "__main__":
    main()
