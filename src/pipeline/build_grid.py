"""Gera a malha hexagonal terrestre de Porto Alegre (raio = 250 m, EPSG:31982).

Uso:
    .venv/bin/python -m src.pipeline.build_grid

Entradas:
    - data/1_raw/RS_setores_CD2022.gpkg (preferencial: exclui apenas massa d'água CD_SIT == "9")
    - data/3_done/setores_poa_limpo.gpkg (fallback caso o GPKG nacional/estadual não esteja local)

Saídas:
    - data/2_processing/malha_hex_250m_poa.gpkg (EPSG:31982 — base métrica oficial)
    - data/2_processing/malha_hex_250m_poa_wgs84.geojson (EPSG:4326 — preview/web)
"""

from __future__ import annotations

import math
from pathlib import Path

import geopandas as gpd
import numpy as np
from shapely import GeometryCollection, MultiPolygon, Polygon, make_valid
from shapely.ops import unary_union

ROOT = Path(__file__).resolve().parents[2]
RAW_SETORES = ROOT / "data" / "1_raw" / "RS_setores_CD2022.gpkg"
CLEAN_SETORES = ROOT / "data" / "3_done" / "setores_poa_limpo.gpkg"
OUT_DIR = ROOT / "data" / "2_processing"
OUT_GPKG = OUT_DIR / "malha_hex_250m_poa.gpkg"
OUT_GEOJSON = OUT_DIR / "malha_hex_250m_poa_wgs84.geojson"

CRS_METRIC = "EPSG:31982"
CRS_WEB = "EPSG:4326"
POA_CD_MUN = "4314902"
RURAL_CD_SIT = {"5", "7", "8"}

HEX_RADIUS_M = 250.0
MIN_HEX_AREA_FRAC = 0.05  # descarta fragmentos residuais < 5% de um hexágono cheio
FULL_HEX_AREA_M2 = (3.0 * math.sqrt(3.0) / 2.0) * (HEX_RADIUS_M**2)


def _extract_polygonal(geom):
    """Mantém apenas componentes poligonais válidos após recorte (remove linhas/pontos soltos)."""
    if geom is None or geom.is_empty:
        return None
    if not geom.is_valid:
        geom = make_valid(geom)
    if isinstance(geom, (Polygon, MultiPolygon)):
        return geom if geom.area > 0 else None
    if isinstance(geom, GeometryCollection):
        polys = [
            g
            for g in geom.geoms
            if isinstance(g, (Polygon, MultiPolygon)) and g.area > 0
        ]
        if not polys:
            return None
        merged = unary_union(polys)
        return (
            merged
            if isinstance(merged, (Polygon, MultiPolygon)) and merged.area > 0
            else None
        )
    return None


def load_terrestrial_sectors() -> tuple[gpd.GeoDataFrame, str]:
    """Carrega os setores terrestres de Porto Alegre em EPSG:31982."""
    if RAW_SETORES.exists():
        setores = gpd.read_file(RAW_SETORES, where=f"CD_MUN = '{POA_CD_MUN}'")
        setores = setores.loc[setores["CD_SIT"].astype(str) != "9"].copy()
        source_label = RAW_SETORES.name
    elif CLEAN_SETORES.exists():
        setores = gpd.read_file(CLEAN_SETORES)
        setores = setores.loc[setores["CD_SIT"].astype(str) != "9"].copy()
        source_label = CLEAN_SETORES.name
    else:
        raise FileNotFoundError(
            f"Nenhuma base de setores encontrada em {RAW_SETORES} ou {CLEAN_SETORES}."
        )

    setores = setores[["CD_SETOR", "NM_BAIRRO", "CD_SIT", "geometry"]].to_crs(
        CRS_METRIC
    )
    setores["geometry"] = setores["geometry"].apply(_extract_polygonal)
    setores = setores.dropna(subset=["geometry"]).reset_index(drop=True)
    return setores, source_label


def generate_hex_grid(
    bounds: tuple[float, float, float, float],
    radius_m: float = HEX_RADIUS_M,
) -> gpd.GeoDataFrame:
    """Gera grade hexagonal regular (flat-top) cobrindo a caixa delimitadora em metros."""
    minx, miny, maxx, maxy = bounds
    dx = 1.5 * radius_m
    dy = math.sqrt(3.0) * radius_m
    angles = np.deg2rad(np.arange(0, 360, 60))
    cos_a = radius_m * np.cos(angles)
    sin_a = radius_m * np.sin(angles)

    cols = math.ceil((maxx - minx) / dx) + 2
    rows = math.ceil((maxy - miny) / dy) + 2
    x0 = minx - radius_m
    y0 = miny - dy

    hexagons: list[Polygon] = []
    for col in range(cols):
        cx = x0 + col * dx
        y_offset = (dy / 2.0) if (col % 2 == 1) else 0.0
        for row in range(rows):
            cy = y0 + row * dy + y_offset
            coords = list(zip(cx + cos_a, cy + sin_a, strict=True))
            hexagons.append(Polygon(coords))

    return gpd.GeoDataFrame({"geometry": hexagons}, crs=CRS_METRIC)


def build_terrestrial_hex_grid(
    radius_m: float = HEX_RADIUS_M,
    min_area_frac: float = MIN_HEX_AREA_FRAC,
) -> gpd.GeoDataFrame:
    """Cria a malha hexagonal recortada ao território terrestre de Porto Alegre."""
    setores, source_label = load_terrestrial_sectors()
    full_hex_area_m2 = (3.0 * math.sqrt(3.0) / 2.0) * (radius_m**2)
    min_area_m2 = full_hex_area_m2 * min_area_frac

    # 1. Contorno terrestre unificado (sem massa d'água)
    land_geom = _extract_polygonal(setores.geometry.union_all())
    if land_geom is None:
        raise RuntimeError("Falha ao construir o polígono terrestre de Porto Alegre.")

    # 2. Grade bruta + pré-filtro espacial via índice + recorte exato pelo território terrestre
    raw_grid = generate_hex_grid(land_geom.bounds, radius_m=radius_m)
    land_gdf = gpd.GeoDataFrame({"geometry": [land_geom]}, crs=CRS_METRIC)
    candidates = raw_grid.sjoin(land_gdf, how="inner", predicate="intersects").drop(
        columns=["index_right"]
    )
    candidates = candidates.reset_index(drop=True)

    clipped_geoms = candidates.geometry.intersection(land_geom).apply(
        _extract_polygonal
    )
    grid = gpd.GeoDataFrame({"geometry": clipped_geoms}, crs=CRS_METRIC)
    grid = grid.dropna(subset=["geometry"]).reset_index(drop=True)

    # 3. Métricas de área e descarte de fragmentos residuais de borda
    areas_m2 = grid.geometry.area
    n_before_filter = len(grid)
    discarded_area_km2 = float(areas_m2.loc[areas_m2 < min_area_m2].sum() / 1e6)
    grid = grid.loc[areas_m2 >= min_area_m2].copy().reset_index(drop=True)

    grid["area_km2"] = (grid.geometry.area / 1e6).round(6)
    grid["area_hex_pct"] = (
        (grid.geometry.area / full_hex_area_m2).clip(upper=1.0).round(4)
    )

    # 4. Ordenação geográfica determinística (Norte -> Sul em faixas, Oeste -> Leste) e id_zona
    centroids = grid.geometry.centroid
    band_m = math.sqrt(3.0) * radius_m / 2.0
    grid["_sort_y"] = -np.round(centroids.y / band_m).astype(int)
    grid["_sort_x"] = centroids.x
    grid = grid.sort_values(["_sort_y", "_sort_x"]).drop(columns=["_sort_y", "_sort_x"])
    grid = grid.reset_index(drop=True)
    grid.insert(0, "id_zona", [f"POA_{i + 1:04d}" for i in range(len(grid))])

    # 5. Atribuição de bairro_referencia (bairro com maior área de sobreposição no hexágono)
    bairros = setores[["NM_BAIRRO", "geometry"]].dissolve(
        by="NM_BAIRRO", as_index=False
    )
    inter_b = gpd.overlay(
        grid[["id_zona", "geometry"]],
        bairros[["NM_BAIRRO", "geometry"]],
        how="intersection",
        keep_geom_type=False,
    )
    inter_b["_area"] = inter_b.geometry.area
    bairro_pred = (
        inter_b.sort_values("_area", ascending=False)
        .drop_duplicates(subset=["id_zona"])
        .set_index("id_zona")["NM_BAIRRO"]
    )
    grid.insert(1, "bairro_referencia", grid["id_zona"].map(bairro_pred))

    # 6. Flag is_rural (> 50% da área do hexágono em setores rurais CD_SIT 5, 7, 8)
    rural_setores = setores.loc[setores["CD_SIT"].astype(str).isin(RURAL_CD_SIT)]
    if len(rural_setores) > 0:
        rural_union = _extract_polygonal(rural_setores.geometry.union_all())
        rural_area = grid.geometry.intersection(rural_union).area
        grid["is_rural"] = (rural_area / grid.geometry.area) > 0.5
    else:
        grid["is_rural"] = False

    # Ordena colunas conforme Grupo A do schema
    grid = grid[
        [
            "id_zona",
            "bairro_referencia",
            "area_km2",
            "area_hex_pct",
            "is_rural",
            "geometry",
        ]
    ]

    print(f"Fonte terrestre: {source_label}")
    print(f"Hexágonos após recorte terrestre: {n_before_filter}")
    print(
        f"Descartados (< {min_area_frac * 100:.0f}% área): "
        f"{n_before_filter - len(grid)} ({discarded_area_km2:.3f} km²)"
    )
    print(
        f"Malha final: {len(grid)} hexágonos | Área total: {grid['area_km2'].sum():.2f} km² "
        f"| Bairros cobertos: {grid['bairro_referencia'].nunique()} "
        f"| Rurais: {int(grid['is_rural'].sum())}"
    )
    return grid


def main() -> None:
    OUT_DIR.mkdir(parents=True, exist_ok=True)
    grid = build_terrestrial_hex_grid()

    grid.to_file(OUT_GPKG, layer="malha_hex_250m_poa", driver="GPKG")
    grid.to_crs(CRS_WEB).to_file(OUT_GEOJSON, driver="GeoJSON")
    print(f"Salvo GPKG ({CRS_METRIC}): {OUT_GPKG}")
    print(f"Salvo GeoJSON ({CRS_WEB}): {OUT_GEOJSON}")


if __name__ == "__main__":
    main()
