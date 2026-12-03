"""Testes de contrato e integridade espacial da malha hexagonal de Porto Alegre."""

from __future__ import annotations

import unittest
from pathlib import Path

import geopandas as gpd

ROOT = Path(__file__).resolve().parents[1]
GPKG_PATH = ROOT / "data" / "2_processing" / "malha_hex_250m_poa.gpkg"
GEOJSON_PATH = ROOT / "data" / "2_processing" / "malha_hex_250m_poa_wgs84.geojson"


class TestMalhaHexagonalPOA(unittest.TestCase):
    @classmethod
    def setUpClass(cls) -> None:
        if not GPKG_PATH.exists():
            raise unittest.SkipTest(
                f"Malha não encontrada em {GPKG_PATH}. Rode build_grid.py."
            )
        cls.grid = gpd.read_file(GPKG_PATH, layer="malha_hex_250m_poa")

    def test_colunas_e_crs(self) -> None:
        expected = {
            "id_zona",
            "bairro_referencia",
            "area_km2",
            "area_hex_pct",
            "is_rural",
            "geometry",
        }
        self.assertEqual(set(self.grid.columns), expected)
        self.assertEqual(self.grid.crs.to_epsg(), 31982)

    def test_chaves_e_nulos(self) -> None:
        self.assertTrue(self.grid["id_zona"].is_unique)
        self.assertEqual(int(self.grid.isna().sum().sum()), 0)
        self.assertTrue(self.grid["id_zona"].str.match(r"^POA_\d{4}$").all())

    def test_integridade_geometrica(self) -> None:
        self.assertEqual(int((~self.grid.is_valid).sum()), 0)
        self.assertEqual(int(self.grid.is_empty.sum()), 0)
        self.assertTrue(self.grid.geom_type.isin(["Polygon", "MultiPolygon"]).all())
        # Sem sobreposição entre hexágonos (tolerância numérica 1e-4 km²)
        diff = (
            abs(self.grid.geometry.area.sum() - self.grid.geometry.union_all().area)
            / 1e6
        )
        self.assertLess(diff, 1e-4)

    def test_faixas_de_area_e_cobertura(self) -> None:
        self.assertGreaterEqual(float(self.grid["area_hex_pct"].min()), 0.05)
        self.assertLessEqual(float(self.grid["area_hex_pct"].max()), 1.0)
        total_km2 = float(self.grid["area_km2"].sum())
        self.assertGreater(total_km2, 470.0)
        self.assertLess(total_km2, 485.0)
        self.assertEqual(int(self.grid["bairro_referencia"].nunique()), 94)

    def test_geojson_wgs84_existe_e_bate(self) -> None:
        self.assertTrue(GEOJSON_PATH.exists())
        gw = gpd.read_file(GEOJSON_PATH)
        self.assertEqual(len(gw), len(self.grid))
        self.assertEqual(gw.crs.to_epsg(), 4326)


if __name__ == "__main__":
    unittest.main()
