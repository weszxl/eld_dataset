"""Testes de contrato Web (GeoJSON estrito RFC 8259 consumível por JavaScript/Leaflet)."""

from __future__ import annotations

import json
import unittest
from pathlib import Path

ROOT = Path(__file__).resolve().parents[1]
GOLD = ROOT / "data" / "4_gold"
WEB_GEOJSON = GOLD / "tabela_mestra_zonas_poa.geojson"
FINAL_ML_GEOJSON = GOLD / "mapa_prioridade_poa.geojson"
WEB_FINAL_ML_GEOJSON = ROOT / "web" / "public" / "data" / "mapa_prioridade_poa.geojson"
WEB_REGION_CLUSTERS = ROOT / "web" / "public" / "data" / "region_clusters.json"
WEB_CYCLEWAYS_GEOJSON = ROOT / "web" / "public" / "data" / "ciclovias_existentes_osm.geojson"
WEB_REGION_CATALOG = ROOT / "web" / "public" / "data" / "region_clusters.json"

REQUIRED_WEB_PROPERTIES = {
    "id_zona",
    "bairro_referencia",
    "area_km2",
    "is_rural",
    "declividade_media_pct",
    "inviavel_relevo",
    "extensao_viaria_metros",
    "viavel_ml",
    "km_ciclovias_existentes",
    "centroide_lat",
    "centroide_lon",
    "qtd_acidentes_ciclistas",
    "indice_gravidade_total",
    "velocidade_media_vias_kmh",
    "densidade_cruzamentos_km2",
    "score_fluxo_motorizado",
    "qtd_paradas_terminais_tp",
    "distancia_ciclovia_km",
    "populacao_total",
    "densidade_hab_km2",
    "renda_mediana_resp",
    "pct_area_fcu",
    "pct_idosos",
    "indice_vulnerabilidade_social",
    "qtd_polos_geradores",
    "comercios_por_km2_bairro",
    "pct_area_verde",
}

GROUP_C_PROPERTIES = {
    "is_hotspot_acidentes",
    "cluster_id",
    "perfil_zona",
    "prob_cluster_critico_rf",
    "score_prioridade",
    "nivel_prioridade",
    "principais_motivos",
}

VALID_NIVEIS = {
    "Crítica",
    "Alta",
    "Média",
    "Baixa",
    "Inviável - Relevo",
    "Sem Malha Viária",
}


def _reject_non_standard_json(constant: str) -> None:
    raise ValueError(f"Constante JSON inválida para JavaScript encontrada: {constant}")


class TestWebGeoJSONContract(unittest.TestCase):
    @classmethod
    def setUpClass(cls) -> None:
        if not WEB_GEOJSON.exists():
            raise unittest.SkipTest(f"GeoJSON não encontrado em {WEB_GEOJSON}.")
        raw_text = WEB_GEOJSON.read_text(encoding="utf-8")
        # Garante JSON estrito (sem NaN ou Infinity literais que quebram JSON.parse no navegador)
        cls.payload = json.loads(raw_text, parse_constant=_reject_non_standard_json)

    def test_estrutura_geojson_e_contagens(self) -> None:
        self.assertEqual(self.payload.get("type"), "FeatureCollection")
        features = self.payload.get("features", [])
        self.assertEqual(len(features), 3166)

        viaveis = sum(1 for f in features if f["properties"]["viavel_ml"])
        inviaveis_relevo = sum(
            1 for f in features if f["properties"]["inviavel_relevo"]
        )
        self.assertEqual(viaveis, 2249)
        self.assertEqual(inviaveis_relevo, 41)

    def test_propriedades_obrigatorias_e_tamanho_leve(self) -> None:
        first_props = set(self.payload["features"][0]["properties"].keys())
        missing = REQUIRED_WEB_PROPERTIES - first_props
        self.assertEqual(
            missing, set(), f"Propriedades ausentes no GeoJSON Web: {missing}"
        )

        # Mantém GeoJSON abaixo de 10 MB para carregamento ágil no navegador
        size_mb = WEB_GEOJSON.stat().st_size / (1024 * 1024)
        self.assertLess(size_mb, 10.0)

    def test_coordenadas_wgs84_validas(self) -> None:
        for feat in self.payload["features"][:50]:
            props = feat["properties"]
            self.assertTrue(-30.30 <= props["centroide_lat"] <= -29.90)
            self.assertTrue(-51.35 <= props["centroide_lon"] <= -51.00)
            self.assertIn(feat["geometry"]["type"], {"Polygon", "MultiPolygon"})

    def test_contrato_grupo_c_quando_mapa_ml_existir(self) -> None:
        if not FINAL_ML_GEOJSON.exists():
            self.skipTest(
                "mapa_prioridade_poa.geojson ainda será gerado pela Dupla 2 (ML)."
            )

        ml_payload = json.loads(
            FINAL_ML_GEOJSON.read_text(encoding="utf-8"),
            parse_constant=_reject_non_standard_json,
        )
        features = ml_payload.get("features", [])
        self.assertEqual(len(features), 3166)

        props_keys = set(features[0]["properties"].keys())
        self.assertEqual(GROUP_C_PROPERTIES - props_keys, set())

        for feat in features:
            p = feat["properties"]
            self.assertIn(p["nivel_prioridade"], VALID_NIVEIS)
            self.assertTrue(0.0 <= float(p["score_prioridade"]) <= 100.0)
            if p["inviavel_relevo"]:
                self.assertEqual(p["nivel_prioridade"], "Inviável - Relevo")

    def test_ciclovias_existentes_publicadas_para_o_mapa(self) -> None:
        payload = json.loads(
            WEB_CYCLEWAYS_GEOJSON.read_text(encoding="utf-8"),
            parse_constant=_reject_non_standard_json,
        )
        self.assertEqual(payload.get("type"), "FeatureCollection")
        features = payload.get("features", [])
        self.assertTrue(features)
        self.assertTrue(
            all(feature["geometry"]["type"] == "LineString" for feature in features)
        )

    def test_catalogo_regioes_cobre_todos_clusters_do_mapa_ml(self) -> None:
        if not WEB_FINAL_ML_GEOJSON.exists() or not WEB_REGION_CLUSTERS.exists():
            self.skipTest("Arquivos de regiões Web ainda não publicados.")

        ml_payload = json.loads(
            WEB_FINAL_ML_GEOJSON.read_text(encoding="utf-8"),
            parse_constant=_reject_non_standard_json,
        )
        catalog = json.loads(
            WEB_REGION_CLUSTERS.read_text(encoding="utf-8"),
            parse_constant=_reject_non_standard_json,
        )

        self.assertEqual(catalog.get("schema_version"), 1)
        self.assertEqual(catalog.get("source"), "project")
        clusters = catalog.get("clusters", [])
        catalog_by_id = {str(entry["id"]): entry for entry in clusters}

        geo_profiles: dict[str, str] = {}
        for feat in ml_payload.get("features", []):
            p = feat["properties"]
            cid = p["cluster_id"]
            if cid == -1:
                continue
            geo_profiles[str(cid)] = p["perfil_zona"]

        self.assertEqual(set(geo_profiles.keys()), set(catalog_by_id.keys()))
        for cid, perfil in geo_profiles.items():
            self.assertEqual(catalog_by_id[cid]["name"], perfil)
            self.assertTrue(catalog_by_id[cid]["color"].startswith("#"))


if __name__ == "__main__":
    unittest.main()
