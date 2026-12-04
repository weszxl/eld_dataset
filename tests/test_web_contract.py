"""Testes de contrato Web (GeoJSON estrito RFC 8259 consumível por JavaScript/Leaflet)."""

from __future__ import annotations

import json
import math
import unittest
from pathlib import Path

ROOT = Path(__file__).resolve().parents[1]
GOLD = ROOT / "data" / "4_gold"
WEB_GEOJSON = GOLD / "tabela_mestra_zonas_poa.geojson"
FINAL_ML_GEOJSON = GOLD / "mapa_prioridade_poa.geojson"
WEB_ROADS_GEOJSON = ROOT / "web" / "public" / "data" / "ruas_por_hexagono_poa.geojson"
MODELS_JSON = ROOT / "web" / "public" / "data" / "modelos.json"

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
        inviaveis_relevo = sum(1 for f in features if f["properties"]["inviavel_relevo"])
        self.assertEqual(viaveis, 2249)
        self.assertEqual(inviaveis_relevo, 41)

    def test_propriedades_obrigatorias_e_tamanho_leve(self) -> None:
        first_props = set(self.payload["features"][0]["properties"].keys())
        missing = REQUIRED_WEB_PROPERTIES - first_props
        self.assertEqual(missing, set(), f"Propriedades ausentes no GeoJSON Web: {missing}")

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
            self.skipTest("mapa_prioridade_poa.geojson ainda será gerado pela Dupla 2 (ML).")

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


class TestWebRoadsGeoJSONContract(unittest.TestCase):
    @classmethod
    def setUpClass(cls) -> None:
        if not WEB_ROADS_GEOJSON.exists():
            raise unittest.SkipTest(f"GeoJSON de ruas não encontrado em {WEB_ROADS_GEOJSON}.")
        if not WEB_GEOJSON.exists():
            raise unittest.SkipTest(f"GeoJSON dos hexágonos não encontrado em {WEB_GEOJSON}.")
        raw_text = WEB_ROADS_GEOJSON.read_text(encoding="utf-8")
        cls.payload = json.loads(raw_text, parse_constant=_reject_non_standard_json)
        cls.zone_ids = {
            feature["properties"]["id_zona"]
            for feature in json.loads(WEB_GEOJSON.read_text(encoding="utf-8"))["features"]
        }

    def test_trechos_de_rua_referenciam_hexagonos_validos(self) -> None:
        self.assertEqual(self.payload.get("type"), "FeatureCollection")
        features = self.payload.get("features", [])
        self.assertGreater(len(features), 1_000)
        self.assertLessEqual(len(features), 3_166)

        for feature in features:
            self.assertEqual(feature["geometry"]["type"], "MultiLineString")
            self.assertIn(feature["properties"]["id_zona"], self.zone_ids)

    def test_trechos_de_rua_em_wgs84_dentro_de_porto_alegre(self) -> None:
        for feature in self.payload["features"][:100]:
            for line in feature["geometry"]["coordinates"]:
                for longitude, latitude in line:
                    self.assertTrue(-30.30 <= latitude <= -29.90)
                    self.assertTrue(-51.35 <= longitude <= -51.00)


class TestModelsPageContract(unittest.TestCase):
    def test_demo_json_uses_supported_schema_and_finite_values(self) -> None:
        payload = json.loads(MODELS_JSON.read_text(encoding="utf-8"), parse_constant=_reject_non_standard_json)

        self.assertEqual(payload["schema_version"], 1)
        self.assertEqual(payload["source"], "demo")
        self.assertEqual(
            {experiment["name"] for experiment in payload["experiments"]},
            {
                "01_clusterizacao_pilares",
                "02_assertividade_externa_risco",
                "03_rf_explicativo_clusters",
            },
        )
        for experiment in payload["experiments"]:
            for run in experiment["runs"]:
                for metric in run["metrics"].values():
                    self.assertTrue(math.isfinite(metric))
                for cluster in run["clusters"]:
                    for value in cluster["profile"].values():
                        self.assertTrue(math.isfinite(value))

    def test_every_page_links_to_models_and_marks_one_current_page(self) -> None:
        pages = ("index.html", "graficos.html", "regioes.html", "modelos.html")
        for page in pages:
            html = (ROOT / "web" / page).read_text(encoding="utf-8")
            self.assertIn('href="./modelos.html"', html)
            self.assertEqual(html.count('aria-current="page"'), 1, page)
        models_html = (ROOT / "web" / "modelos.html").read_text(encoding="utf-8")
        self.assertIn('href="./modelos.html" aria-current="page"', models_html)


if __name__ == "__main__":
    unittest.main()
