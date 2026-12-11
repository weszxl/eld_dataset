"""Agrega todos os pilares na malha hexagonal de Porto Alegre (R = 250 m, EPSG:31982).

Uso:
    .venv/bin/python -m src.pipeline.aggregate_pillars

Entrada base:
    - data/2_processing/malha_hex_250m_poa.gpkg

Saídas (data/4_gold/):
    - dataset_zonas_poa.gpkg (EPSG:31982 — base oficial para modelagem ML)
    - dataset_zonas_poa.csv (tabular sem geometria)
    - tabela_mestra_zonas_poa.geojson (EPSG:4326 — pronto para preview/Web)
"""

from __future__ import annotations

import re
import unicodedata
from collections import defaultdict
from pathlib import Path

import geopandas as gpd
import numpy as np
import pandas as pd
from scipy.spatial import cKDTree
from shapely import MultiPolygon, Point, Polygon, make_valid, wkt
from shapely.ops import unary_union

ROOT = Path(__file__).resolve().parents[2]
RAW = ROOT / "data" / "1_raw"
PROC = ROOT / "data" / "2_processing"
DONE = ROOT / "data" / "3_done"
GOLD = ROOT / "data" / "4_gold"

GRID_GPKG = PROC / "malha_hex_250m_poa.gpkg"
OUT_GPKG = GOLD / "dataset_zonas_poa.gpkg"
OUT_CSV = GOLD / "dataset_zonas_poa.csv"
OUT_GEOJSON = GOLD / "tabela_mestra_zonas_poa.geojson"

CRS_METRIC = "EPSG:31982"
CRS_WEB = "EPSG:4326"
SLOPE_LIMIT_PCT = 8.0

# De-para dos 16 nomes abreviados em total_por_bairro.csv para NM_BAIRRO normalizado (IBGE)
BAIRRO_ALIAS: dict[str, str] = {
    "ABERTA DOS MORR": "ABERTA DOS MORROS",
    "BOA VISTA DO SU": "BOA VISTA DO SUL",
    "CEL AP BORGES": "CORONEL APARICIO BORGES",
    "CENTRO HISTORIC": "CENTRO HISTORICO",
    "CHACARA PEDRAS": "CHACARA DAS PEDRAS",
    "JAR LEOPOLDINA": "JARDIM LEOPOLDINA",
    "JAR SAO PEDRO": "JARDIM SAO PEDRO",
    "LOMBA PINHEIRO": "LOMBA DO PINHEIRO",
    "MENINO DEUS": "MENINO-DEUS",
    "MOINHOS VENTO": "MOINHOS DE VENTO",
    "MONT SERRAT": "MONTSERRAT",
    "PARQUE STA FE": "PARQUE SANTA FE",
    "PASSO DAS PEDRA": "PASSO DAS PEDRAS",
    "SANTA M GORETTI": "SANTA MARIA GORETTI",
    "STA ROSA LIMA": "SANTA ROSA DE LIMA",
    "VL JOAO PESSOA": "VILA JOAO PESSOA",
}

HIERARQUIA_PESO: dict[str, float] = {
    "motorway": 4.0,
    "motorway_link": 4.0,
    "trunk": 4.0,
    "trunk_link": 4.0,
    "primary": 3.0,
    "primary_link": 3.0,
    "secondary": 2.0,
    "secondary_link": 2.0,
    "tertiary": 2.0,
    "tertiary_link": 2.0,
    "busway": 2.0,
    "residential": 1.0,
    "unclassified": 1.0,
    "living_street": 1.0,
    "service": 1.0,
    "track": 1.0,
}


def _norm_text(value: object) -> str:
    if value is None or (isinstance(value, float) and pd.isna(value)):
        return ""
    text = (
        unicodedata.normalize("NFKD", str(value))
        .encode("ASCII", "ignore")
        .decode("utf-8")
        .upper()
        .strip()
    )
    return re.sub(r"\s+", " ", text)


def _peso_fluxo_via(hierarquia: object) -> float:
    if hierarquia is None or (isinstance(hierarquia, float) and pd.isna(hierarquia)):
        return 0.0
    tokens = str(hierarquia).lower().split()
    pesos = [HIERARQUIA_PESO.get(tok, 0.0) for tok in tokens]
    return max(pesos) if pesos else 0.0


def _count_points_within(
    grid: gpd.GeoDataFrame,
    points: gpd.GeoDataFrame,
    col_name: str,
) -> pd.Series:
    joined = gpd.sjoin(
        points[["geometry"]],
        grid[["id_zona", "geometry"]],
        how="inner",
        predicate="within",
    )
    counts = joined.groupby("id_zona").size()
    return grid["id_zona"].map(counts).fillna(0).astype(int).rename(col_name)


def _nearest_distance_m(
    centroids: gpd.GeoSeries, target_points: gpd.GeoDataFrame
) -> np.ndarray:
    if len(target_points) == 0:
        return np.full(len(centroids), np.nan)
    target_union = target_points.geometry.union_all()
    return centroids.distance(target_union).round(1).to_numpy()


def _count_within_radius(
    grid: gpd.GeoDataFrame,
    centroids: gpd.GeoSeries,
    target_points: gpd.GeoDataFrame,
    radius_m: float,
) -> pd.Series:
    buffers = gpd.GeoDataFrame(
        {"id_zona": grid["id_zona"].values, "geometry": centroids.buffer(radius_m)},
        crs=CRS_METRIC,
    )
    joined = gpd.sjoin(
        target_points[["geometry"]],
        buffers,
        how="inner",
        predicate="within",
    )
    counts = joined.groupby("id_zona").size()
    return grid["id_zona"].map(counts).fillna(0).astype(int)


def aggregate_pilar1_acidentes(grid: gpd.GeoDataFrame) -> pd.DataFrame:
    """Agrega sinistros com ciclistas e gravidade (limpo_03 atualizado)."""
    acid = gpd.read_file(DONE / "limpo_03_geolocalizacao_acidentes.geojson").to_crs(
        CRS_METRIC
    )
    joined = gpd.sjoin(
        acid[["feridos", "fatais", "indice_gravidade", "geometry"]],
        grid[["id_zona", "geometry"]],
        how="inner",
        predicate="within",
    )
    resumo = joined.groupby("id_zona").agg(
        qtd_acidentes_ciclistas=("indice_gravidade", "count"),
        indice_gravidade_total=("indice_gravidade", "sum"),
        qtd_feridos_ciclistas=("feridos", "sum"),
        qtd_fatais_ciclistas=("fatais", "sum"),
    )
    out = pd.DataFrame(index=grid["id_zona"])
    for col in resumo.columns:
        out[col] = out.index.map(resumo[col]).fillna(0).astype(int)
    return out.reset_index()


def aggregate_pilar1_cruzamentos(grid: gpd.GeoDataFrame) -> pd.DataFrame:
    """Extrai interseções viárias reais (nós únicos u/v com grau >= 3) e calcula densidade."""
    cruz = gpd.read_file(DONE / "limpo_04_cruzamentos.geojson").to_crs(CRS_METRIC)
    neighbors: dict[int, set[int]] = defaultdict(set)
    node_coords: dict[int, tuple[float, float]] = {}

    for u, v, geom in zip(cruz["u"], cruz["v"], cruz.geometry, strict=True):
        if geom is None or geom.is_empty:
            continue
        u_int, v_int = int(u), int(v)
        if u_int == v_int:
            continue
        neighbors[u_int].add(v_int)
        neighbors[v_int].add(u_int)
        coords = geom.coords
        if u_int not in node_coords:
            node_coords[u_int] = coords[0][:2]
        if v_int not in node_coords:
            node_coords[v_int] = coords[-1][:2]

    inter_pts = [
        Point(node_coords[nid])
        for nid, adj in neighbors.items()
        if len(adj) >= 3 and nid in node_coords
    ]
    nodes_gdf = gpd.GeoDataFrame({"geometry": inter_pts}, crs=CRS_METRIC)

    out = pd.DataFrame({"id_zona": grid["id_zona"]})
    out["qtd_cruzamentos"] = _count_points_within(
        grid, nodes_gdf, "qtd_cruzamentos"
    ).values
    out["densidade_cruzamentos_km2"] = (
        out["qtd_cruzamentos"] / grid["area_km2"].values
    ).round(2)
    return out


def aggregate_pilar1_vias_e_declividade(grid: gpd.GeoDataFrame) -> pd.DataFrame:
    """Cruza limpo_06, limpo_07 e inclinacao_por_rua_poa_limpo.csv via overlay métrico."""
    vel = gpd.read_file(DONE / "limpo_06_velocidade_maxima.geojson")[
        ["u", "v", "key", "name", "velocidade_max_kmh", "geometry"]
    ].to_crs(CRS_METRIC)
    traf = gpd.read_file(DONE / "limpo_07_proxy_volume_trafego.geojson")[
        ["u", "v", "key", "hierarquia_viaria"]
    ]
    vias = vel.merge(traf, on=["u", "v", "key"], how="left")
    vias["peso_fluxo"] = vias["hierarquia_viaria"].apply(_peso_fluxo_via)

    # Tabela de declividade por nome de rua (suporta nomes compostos separados por vírgula)
    inc = pd.read_csv(RAW / "inclinacao_por_rua_poa_limpo.csv")
    inc_exact: dict[str, list[float]] = defaultdict(list)
    inc_token: dict[str, list[float]] = defaultdict(list)
    for nome, val in zip(inc["nome_rua"], inc["inclinacao_media_pct"], strict=True):
        full_k = _norm_text(nome)
        if full_k:
            inc_exact[full_k].append(float(val))
        for part in str(nome).split(","):
            pk = _norm_text(part)
            if pk:
                inc_token[pk].append(float(val))

    exact_map = {k: float(np.mean(v)) for k, v in inc_exact.items()}
    token_map = {k: float(np.mean(v)) for k, v in inc_token.items()}

    def _match_slope(val: object) -> float:
        if val is None or (isinstance(val, float) and pd.isna(val)):
            return np.nan
        items = list(val) if isinstance(val, (list, tuple, np.ndarray)) else [val]
        vals = []
        for item in items:
            k = _norm_text(item)
            if k in exact_map:
                vals.append(exact_map[k])
            elif k in token_map:
                vals.append(token_map[k])
        return float(np.mean(vals)) if vals else np.nan

    vias["inclinacao_pct"] = vias["name"].apply(_match_slope)

    inter = gpd.overlay(
        vias[["velocidade_max_kmh", "peso_fluxo", "inclinacao_pct", "geometry"]],
        grid[["id_zona", "geometry"]],
        how="intersection",
        keep_geom_type=False,
    )
    inter["len_m"] = inter.geometry.length
    inter = inter.loc[inter["len_m"] > 0].copy()

    # Extensão viária total (m)
    ext_m = inter.groupby("id_zona")["len_m"].sum()

    # Velocidade média ponderada pelo comprimento
    v_valid = inter.loc[
        inter["velocidade_max_kmh"].notna() & (inter["velocidade_max_kmh"] > 0)
    ]
    vel_w = (v_valid["velocidade_max_kmh"] * v_valid["len_m"]).groupby(
        v_valid["id_zona"]
    ).sum() / v_valid.groupby("id_zona")["len_m"].sum()

    # Fluxo motorizado médio ponderado pelo comprimento (apenas vias motorizadas)
    f_valid = inter.loc[inter["peso_fluxo"] > 0]
    fluxo_w = (f_valid["peso_fluxo"] * f_valid["len_m"]).groupby(
        f_valid["id_zona"]
    ).sum() / f_valid.groupby("id_zona")["len_m"].sum()

    # Declividade média ponderada pelo comprimento
    s_valid = inter.loc[inter["inclinacao_pct"].notna()]
    slope_w = (s_valid["inclinacao_pct"] * s_valid["len_m"]).groupby(
        s_valid["id_zona"]
    ).sum() / s_valid.groupby("id_zona")["len_m"].sum()

    out = pd.DataFrame({"id_zona": grid["id_zona"]})
    out["extensao_viaria_metros"] = out["id_zona"].map(ext_m).fillna(0.0).round(1)
    out["velocidade_media_vias_kmh"] = out["id_zona"].map(vel_w).round(1)
    out["score_fluxo_motorizado"] = out["id_zona"].map(fluxo_w).round(2)
    out["declividade_media_pct"] = out["id_zona"].map(slope_w).round(2)

    slope_imp, slope_orig = impute_slope_idw(
        grid=grid,
        slope_pct=out["declividade_media_pct"],
        has_roads=out["extensao_viaria_metros"] > 0,
    )
    out["declividade_media_pct_imputada"] = slope_imp
    out["declividade_origem"] = slope_orig

    # Filtro rígido usa apenas declividade medida (> 8%), evitando descartar por estimativa
    out["inviavel_relevo"] = (out["declividade_media_pct"] > SLOPE_LIMIT_PCT).fillna(
        False
    )
    out["viavel_ml"] = (out["extensao_viaria_metros"] > 0) & (~out["inviavel_relevo"])
    return out


def impute_slope_idw(
    grid: gpd.GeoDataFrame,
    slope_pct: pd.Series,
    has_roads: pd.Series,
    k: int = 6,
    max_radius_m: float = 1000.0,
    min_neighbors: int = 2,
    power: float = 2.0,
) -> tuple[np.ndarray, np.ndarray]:
    """Imputa declividade ausente em zonas com vias usando IDW em EPSG:31982 + mediana do bairro.

    Opera por índice posicional (0..N-1) para evitar desalinhamento de índices.
    Zonas sem malha viária permanecem NaN ('sem_vias').
    """
    centroids = grid.geometry.centroid
    coords = np.column_stack([centroids.x.to_numpy(), centroids.y.to_numpy()])
    vals = slope_pct.to_numpy(dtype=float)
    roads_arr = has_roads.to_numpy(dtype=bool)
    bairros = grid["bairro_referencia"].to_numpy()

    valid_mask = ~np.isnan(vals)
    imputed = vals.copy()
    origin = np.where(valid_mask, "original", np.where(roads_arr, "pendente", "sem_vias")).astype(
        object
    )

    n_valid = int(valid_mask.sum())
    if n_valid > 0:
        valid_coords = coords[valid_mask]
        valid_vals = vals[valid_mask]
        tree = cKDTree(valid_coords)
        k_query = min(k, n_valid)

        for idx in np.flatnonzero(origin == "pendente"):
            dists, nbrs = tree.query(
                coords[idx], k=k_query, distance_upper_bound=max_radius_m
            )
            dists = np.atleast_1d(dists)
            nbrs = np.atleast_1d(nbrs)
            ok = np.isfinite(dists) & (dists > 0) & (nbrs < n_valid)
            if int(ok.sum()) >= min_neighbors:
                weights = 1.0 / (dists[ok] ** power)
                est = float(np.sum(valid_vals[nbrs[ok]] * weights) / np.sum(weights))
                imputed[idx] = round(est, 2)
                origin[idx] = "idw"

    # Fallback 1: mediana do bairro (calculada sobre valores originais + IDW)
    pending_idx = np.flatnonzero(origin == "pendente")
    if len(pending_idx) > 0:
        tmp = pd.DataFrame({"bairro": bairros, "val": imputed})
        med_bairro = tmp.groupby("bairro")["val"].median().to_dict()
        med_global = float(np.nanmedian(imputed)) if np.any(~np.isnan(imputed)) else np.nan
        for idx in pending_idx:
            b_val = med_bairro.get(bairros[idx], np.nan)
            if pd.notna(b_val):
                imputed[idx] = round(float(b_val), 2)
                origin[idx] = "mediana_bairro"
            elif pd.notna(med_global):
                imputed[idx] = round(med_global, 2)
                origin[idx] = "mediana_global"

    return imputed, origin.astype(str)


def aggregate_ciclovias(grid: gpd.GeoDataFrame) -> pd.DataFrame:
    """Calcula extensão de ciclovias existentes (km) e distância até a rede (km)."""
    ciclo = gpd.read_file(DONE / "limpo_05_ciclovias_existentes.geojson").to_crs(
        CRS_METRIC
    )
    inter = gpd.overlay(
        ciclo[["geometry"]],
        grid[["id_zona", "geometry"]],
        how="intersection",
        keep_geom_type=False,
    )
    km_series = (inter.geometry.length / 1000.0).groupby(inter["id_zona"]).sum()
    rede_unificada = ciclo.geometry.union_all()
    dist_km = (grid.geometry.distance(rede_unificada) / 1000.0).round(3)

    out = pd.DataFrame({"id_zona": grid["id_zona"]})
    out["km_ciclovias_existentes"] = out["id_zona"].map(km_series).fillna(0.0).round(3)
    out["distancia_ciclovia_km"] = dist_km.values
    return out


def aggregate_pilar2_ibge(grid: gpd.GeoDataFrame) -> pd.DataFrame:
    """Interpolação areal de população, renda (V06006), idosos e FCUs (IBGE 2022)."""
    setores = gpd.read_file(DONE / "setores_poa_limpo.gpkg").to_crs(CRS_METRIC)
    setores["area_setor_m2"] = setores.geometry.area

    inter = gpd.overlay(
        setores[
            ["v0001", "V06006", "pct_idosos", "is_fcu", "area_setor_m2", "geometry"]
        ],
        grid[["id_zona", "geometry"]],
        how="intersection",
        keep_geom_type=False,
    )
    inter["area_int_m2"] = inter.geometry.area
    inter = inter.loc[inter["area_int_m2"] > 0].copy()
    inter["frac_setor"] = (inter["area_int_m2"] / inter["area_setor_m2"]).clip(
        upper=1.0
    )
    inter["pop_aloc"] = inter["v0001"] * inter["frac_setor"]

    pop_sum = inter.groupby("id_zona")["pop_aloc"].sum()

    def _weighted_mean(col: str) -> pd.Series:
        sub = inter.loc[inter[col].notna()].copy()
        # Usa população alocada como peso; fallback para área se setor tem pop 0
        w = np.where(sub["pop_aloc"] > 0, sub["pop_aloc"], sub["area_int_m2"] * 1e-6)
        sub["_w"] = w
        sub["_wv"] = sub[col] * w
        return sub.groupby("id_zona")["_wv"].sum() / sub.groupby("id_zona")["_w"].sum()

    renda = _weighted_mean("V06006")
    idosos = _weighted_mean("pct_idosos")

    fcu_area = (
        inter.loc[inter["is_fcu"].astype(bool)].groupby("id_zona")["area_int_m2"].sum()
    )
    hex_area_m2 = grid.set_index("id_zona").geometry.area

    out = pd.DataFrame({"id_zona": grid["id_zona"]})
    out["populacao_total"] = out["id_zona"].map(pop_sum).fillna(0.0).round(1)
    out["densidade_hab_km2"] = (out["populacao_total"] / grid["area_km2"].values).round(
        1
    )
    out["renda_mediana_resp"] = out["id_zona"].map(renda).round(2)
    out["pct_idosos"] = out["id_zona"].map(idosos).round(2)
    out["pct_area_fcu"] = (
        (
            out["id_zona"].map(fcu_area).fillna(0.0)
            / out["id_zona"].map(hex_area_m2)
            * 100.0
        )
        .clip(0.0, 100.0)
        .round(2)
    )

    # Índice de vulnerabilidade socioeconômica (0-1): 70% baixa renda (percentil invertido) + 30% FCU
    inv_renda = 1.0 - out["renda_mediana_resp"].rank(pct=True)
    fcu_norm = out["pct_area_fcu"] / 100.0
    vuln = (0.7 * inv_renda + 0.3 * fcu_norm).round(4)
    # Se renda é NaN (sigilo/vazio), preserva NaN exceto se houver área FCU explícita
    out["indice_vulnerabilidade_social"] = np.where(
        inv_renda.notna(), vuln, np.where(fcu_norm > 0, fcu_norm.round(4), np.nan)
    )
    return out


def aggregate_polos_e_acesso(grid: gpd.GeoDataFrame) -> pd.DataFrame:
    """Agrega polos geradores (Pilar 2 + Pilar 5) e distâncias contínuas de acesso."""
    centroids = grid.geometry.centroid

    escolas = gpd.read_file(DONE / "escolas_poa_limpo.gpkg").to_crs(CRS_METRIC)
    cnes = gpd.read_file(DONE / "cnes_poa_limpo.gpkg").to_crs(CRS_METRIC)
    assist = gpd.read_file(DONE / "assistencia_poa_limpo.gpkg").to_crs(CRS_METRIC)

    # POIs classificados (WKT já está em EPSG:31982!) — filtra só Lazer e Comércio
    pois_df = pd.read_csv(RAW / "pontos_interesse_classificados.csv")
    pois_df = pois_df.loc[pois_df["categoria"].isin(["Lazer", "Comércio"])].copy()
    pois_gdf = gpd.GeoDataFrame(
        pois_df[["id", "categoria"]],
        geometry=pois_df["geometry"].apply(wkt.loads),
        crs=CRS_METRIC,
    )

    out = pd.DataFrame({"id_zona": grid["id_zona"]})
    out["qtd_escolas"] = _count_points_within(grid, escolas, "qtd_escolas").values
    out["qtd_saude_sus"] = _count_points_within(grid, cnes, "qtd_saude_sus").values
    out["qtd_assistencia"] = _count_points_within(
        grid, assist, "qtd_assistencia"
    ).values
    out["qtd_lazer_comercio"] = _count_points_within(
        grid, pois_gdf, "qtd_lazer_comercio"
    ).values
    out["qtd_polos_geradores"] = (
        out["qtd_escolas"]
        + out["qtd_saude_sus"]
        + out["qtd_assistencia"]
        + out["qtd_lazer_comercio"]
    )

    # Distâncias contínuas em metros (evita efeito piso de zeros na periferia)
    ubs = cnes.loc[cnes["TP_UNIDADE"].astype(str) == "2"]
    hosp_urg = cnes.loc[cnes["TP_UNIDADE"].astype(str).isin(["5", "7", "21", "73"])]
    esc_pub = escolas.loc[escolas["rede_score"] == "Pública"]

    out["dist_ubs_m"] = _nearest_distance_m(centroids, ubs)
    out["dist_hosp_urg_m"] = _nearest_distance_m(centroids, hosp_urg)
    out["dist_esc_pub_m"] = _nearest_distance_m(centroids, esc_pub)
    out["n_esc_pub_2km"] = _count_within_radius(grid, centroids, esc_pub, 2000.0).values
    out["dist_assist_m"] = _nearest_distance_m(centroids, assist)

    # Densidade comercial por bairro (total_por_bairro.csv -> 94/94 bairros)
    com_df = pd.read_csv(RAW / "total_por_bairro.csv")
    com_df["key"] = com_df["bairro"].apply(_norm_text).replace(BAIRRO_ALIAS)
    com_map = com_df.groupby("key")["total"].sum().to_dict()

    bairro_keys = grid["bairro_referencia"].apply(_norm_text)
    bairro_area = grid.groupby(bairro_keys)["area_km2"].sum().to_dict()
    out["comercios_por_km2_bairro"] = [
        round(com_map.get(k, np.nan) / bairro_area[k], 1) if k in com_map else np.nan
        for k in bairro_keys
    ]
    return out


def aggregate_pilar3_transporte(grid: gpd.GeoDataFrame) -> pd.DataFrame:
    """Agrega paradas e terminais de transporte público (pilar3_paradas.csv)."""
    par = pd.read_csv(DONE / "pilar3_paradas.csv")
    par = par.dropna(subset=["lat", "lon"]).copy()
    par_gdf = gpd.GeoDataFrame(
        par[["terminal"]],
        geometry=gpd.points_from_xy(par["lon"], par["lat"]),
        crs=CRS_WEB,
    ).to_crs(CRS_METRIC)

    term_mask = par_gdf["terminal"].fillna("").astype(str).str.strip() != ""
    out = pd.DataFrame({"id_zona": grid["id_zona"]})
    out["qtd_paradas_terminais_tp"] = _count_points_within(
        grid, par_gdf, "qtd_paradas_terminais_tp"
    ).values
    out["qtd_terminais_tp"] = _count_points_within(
        grid, par_gdf.loc[term_mask], "qtd_terminais_tp"
    ).values
    return out


def aggregate_pilar4_areas_verdes(grid: gpd.GeoDataFrame) -> pd.DataFrame:
    """Calcula percentual de cobertura de áreas verdes (dissolvendo sobreposições)."""
    df_v = pd.read_csv(RAW / "todas_areas_verdes_poa.csv", usecols=["geometry"])
    df_v = df_v.dropna(subset=["geometry"]).copy()
    geoms = df_v["geometry"].apply(wkt.loads)
    polys = [
        make_valid(g)
        for g in geoms
        if isinstance(g, (Polygon, MultiPolygon)) and not g.is_empty
    ]
    verdes_gdf = gpd.GeoDataFrame({"geometry": polys}, crs=CRS_WEB).to_crs(CRS_METRIC)
    verdes_union = unary_union(verdes_gdf.geometry.values)

    inter_area_m2 = grid.geometry.intersection(verdes_union).area
    pct_verde = (inter_area_m2 / grid.geometry.area * 100.0).clip(0.0, 100.0).round(2)

    return pd.DataFrame(
        {"id_zona": grid["id_zona"], "pct_area_verde": pct_verde.values}
    )


def build_gold_dataset() -> gpd.GeoDataFrame:
    """Executa todas as agregações e consolida o dataset oficial na malha hexagonal."""
    if not GRID_GPKG.exists():
        raise FileNotFoundError(
            f"Malha não encontrada em {GRID_GPKG}. Execute 'python -m src.pipeline.build_grid' primeiro."
        )

    grid = gpd.read_file(GRID_GPKG, layer="malha_hex_250m_poa").to_crs(CRS_METRIC)
    centroids_wgs84 = grid.geometry.centroid.to_crs(CRS_WEB)
    grid["centroide_lat"] = centroids_wgs84.y.round(6)
    grid["centroide_lon"] = centroids_wgs84.x.round(6)

    print("1/7 Agregando Pilar 1 (Acidentes e Gravidade)...")
    df_acid = aggregate_pilar1_acidentes(grid)
    print("2/7 Agregando Pilar 1 (Cruzamentos únicos)...")
    df_cruz = aggregate_pilar1_cruzamentos(grid)
    print("3/7 Agregando Pilar 1 + 4/5 (Vias, Velocidade, Fluxo e Declividade)...")
    df_vias = aggregate_pilar1_vias_e_declividade(grid)
    print("4/7 Agregando Pilar 1/6 (Ciclovias Existentes e Distância)...")
    df_ciclo = aggregate_ciclovias(grid)
    print("5/7 Agregando Pilar 2 (IBGE: População, Renda, Idosos, FCU)...")
    df_ibge = aggregate_pilar2_ibge(grid)
    print("6/7 Agregando Pilar 2/5 (Polos Geradores, Distâncias e Comércio)...")
    df_polos = aggregate_polos_e_acesso(grid)
    print("7/7 Agregando Pilar 3 (Transporte) e Pilar 4 (Áreas Verdes)...")
    df_tp = aggregate_pilar3_transporte(grid)
    df_verde = aggregate_pilar4_areas_verdes(grid)

    merged = grid
    for part in [
        df_vias,
        df_ciclo,
        df_acid,
        df_cruz,
        df_tp,
        df_ibge,
        df_polos,
        df_verde,
    ]:
        merged = merged.merge(part, on="id_zona", how="left", validate="one_to_one")

    # Ordena colunas conforme Grupo A + Grupo B do schema oficial
    col_order = [
        # Grupo A
        "id_zona",
        "bairro_referencia",
        "area_km2",
        "area_hex_pct",
        "is_rural",
        "declividade_media_pct",
        "declividade_media_pct_imputada",
        "declividade_origem",
        "inviavel_relevo",
        "extensao_viaria_metros",
        "viavel_ml",
        "km_ciclovias_existentes",
        "centroide_lat",
        "centroide_lon",
        # Grupo B — Pilar 1
        "qtd_acidentes_ciclistas",
        "indice_gravidade_total",
        "qtd_feridos_ciclistas",
        "qtd_fatais_ciclistas",
        "velocidade_media_vias_kmh",
        "qtd_cruzamentos",
        "densidade_cruzamentos_km2",
        "score_fluxo_motorizado",
        # Grupo B — Pilar 3 e 6
        "qtd_paradas_terminais_tp",
        "qtd_terminais_tp",
        "distancia_ciclovia_km",
        # Grupo B — Pilar 2
        "populacao_total",
        "densidade_hab_km2",
        "renda_mediana_resp",
        "pct_area_fcu",
        "pct_idosos",
        "indice_vulnerabilidade_social",
        # Grupo B — Polos e Acesso (Pilar 2/5)
        "qtd_escolas",
        "qtd_saude_sus",
        "qtd_assistencia",
        "qtd_lazer_comercio",
        "qtd_polos_geradores",
        "dist_ubs_m",
        "dist_hosp_urg_m",
        "dist_esc_pub_m",
        "n_esc_pub_2km",
        "dist_assist_m",
        "comercios_por_km2_bairro",
        # Grupo B — Pilar 4
        "pct_area_verde",
        # Geometria
        "geometry",
    ]
    merged = gpd.GeoDataFrame(merged[col_order], geometry="geometry", crs=CRS_METRIC)
    return merged


def main() -> None:
    GOLD.mkdir(parents=True, exist_ok=True)
    dataset = build_gold_dataset()

    dataset.to_file(OUT_GPKG, layer="dataset_zonas_poa", driver="GPKG")
    dataset.drop(columns=["geometry"]).to_csv(OUT_CSV, index=False)
    dataset.to_crs(CRS_WEB).to_file(OUT_GEOJSON, driver="GeoJSON")

    print("\n=== DATASET GOLD GERADO COM SUCESSO ===")
    print(f"Total de zonas: {len(dataset)} | Colunas: {len(dataset.columns)}")
    print(
        f"Viáveis ML: {int(dataset['viavel_ml'].sum())} "
        f"| Sem vias: {int((dataset['extensao_viaria_metros'] == 0).sum())} "
        f"| Inviável relevo (> {SLOPE_LIMIT_PCT:.0f}%): {int(dataset['inviavel_relevo'].sum())}"
    )
    orig_counts = dataset.loc[dataset["viavel_ml"], "declividade_origem"].value_counts().to_dict()
    print(f"Declividade em viavel_ml (origem): {orig_counts}")
    print(
        f"Acidentes alocados: {int(dataset['qtd_acidentes_ciclistas'].sum())} "
        f"| Gravidade total: {int(dataset['indice_gravidade_total'].sum())} "
        f"| População total: {dataset['populacao_total'].sum():,.0f}"
    )
    print(f"GPKG ({CRS_METRIC}): {OUT_GPKG}")
    print(f"CSV tabular       : {OUT_CSV}")
    print(f"GeoJSON ({CRS_WEB}): {OUT_GEOJSON}")


if __name__ == "__main__":
    main()
