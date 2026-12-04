"""Exporta ruas recortadas pelos hexágonos para a aplicação Web.

Uso:
    .venv/bin/python -m src.pipeline.export_web_roads
"""

from __future__ import annotations

import json
from pathlib import Path

import geopandas as gpd
from shapely.geometry import GeometryCollection, LineString, MultiLineString

ROOT = Path(__file__).resolve().parents[2]
ROADS_INPUT = ROOT / "ruas_poa.gpkg"
ZONES_INPUT = ROOT / "data" / "4_gold" / "tabela_mestra_zonas_poa.geojson"
WEB_ROADS_OUTPUT = ROOT / "web" / "public" / "data" / "ruas_por_hexagono_poa.geojson"

CRS_METRIC = "EPSG:31982"
CRS_WEB = "EPSG:4326"
SIMPLIFY_TOLERANCE_M = 2.0
MIN_LINE_LENGTH_M = 0.3


def _line_parts(geometry) -> list[LineString]:
    if isinstance(geometry, LineString):
        return [geometry]
    if isinstance(geometry, MultiLineString | GeometryCollection):
        return [part for item in geometry.geoms for part in _line_parts(item)]
    return []


def export_web_roads(
    roads_path: Path = ROADS_INPUT,
    zones_path: Path = ZONES_INPUT,
    output_path: Path = WEB_ROADS_OUTPUT,
) -> Path:
    """Recorta cada rua nos limites dos hexágonos e exporta linhas leves em WGS84."""
    for input_path in (roads_path, zones_path):
        if not input_path.exists():
            raise FileNotFoundError(f"Arquivo de entrada não encontrado: {input_path}")

    roads = gpd.read_file(roads_path, columns=["geometry"])
    zones = gpd.read_file(zones_path, columns=["id_zona", "geometry"])
    if roads.crs is None or zones.crs is None:
        raise ValueError("As camadas de ruas e hexágonos precisam informar o CRS.")

    roads = roads.to_crs(CRS_METRIC)
    zones = zones.to_crs(CRS_METRIC).reset_index(drop=True)
    candidates = gpd.sjoin(
        roads[["geometry"]],
        zones[["id_zona", "geometry"]],
        how="inner",
        predicate="intersects",
    )
    zone_geometries = zones.geometry
    lines_by_zone: dict[str, list[LineString]] = {}

    for _, candidate in candidates.iterrows():
        clipped = candidate.geometry.intersection(zone_geometries.loc[candidate["index_right"]])
        for line in _line_parts(clipped):
            if line.length <= MIN_LINE_LENGTH_M:
                continue
            simplified = line.simplify(SIMPLIFY_TOLERANCE_M, preserve_topology=True)
            if not simplified.is_empty and simplified.length > MIN_LINE_LENGTH_M:
                lines_by_zone.setdefault(candidate["id_zona"], []).append(simplified)

    if not lines_by_zone:
        raise RuntimeError("O recorte não produziu trechos de rua para os hexágonos.")

    records = [
        {"id_zona": zone_id, "geometry": MultiLineString(lines)}
        for zone_id, lines in lines_by_zone.items()
    ]
    web_roads = gpd.GeoDataFrame(records, geometry="geometry", crs=CRS_METRIC).to_crs(CRS_WEB)
    output_path.parent.mkdir(parents=True, exist_ok=True)
    payload = json.loads(web_roads.to_json(drop_id=True, ensure_ascii=False))
    output_path.write_text(
        json.dumps(payload, ensure_ascii=False, separators=(",", ":")),
        encoding="utf-8",
    )
    print(f"GeoJSON Web: {output_path}")
    segment_count = sum(len(lines) for lines in lines_by_zone.values())
    print(
        f"Zonas com ruas: {len(web_roads):,} · trechos: {segment_count:,} "
        f"· tamanho: {output_path.stat().st_size / 1e6:.1f} MB"
    )
    return output_path


if __name__ == "__main__":
    export_web_roads()
