"""Testes de contrato, integridade espacial e conservação de totais do dataset Gold."""

from __future__ import annotations

import unittest
from pathlib import Path

import geopandas as gpd
import pandas as pd

ROOT = Path(__file__).resolve().parents[1]
GOLD = ROOT / "data" / "4_gold"
GPKG_PATH = GOLD / "dataset_zonas_poa.gpkg"
CSV_PATH = GOLD / "dataset_zonas_poa.csv"
GEOJSON_PATH = GOLD / "tabela_mestra_zonas_poa.geojson"

REQUIRED_NON_NULL = [
    "id_zona",
    "bairro_referencia",
    "area_km2",
    "area_hex_pct",
    "is_rural",
    "declividade_origem",
    "inviavel_relevo",
    "extensao_viaria_metros",
    "viavel_ml",
    "km_ciclovias_existentes",
    "centroide_lat",
    "centroide_lon",
    "qtd_acidentes_ciclistas",
    "indice_gravidade_total",
    "qtd_feridos_ciclistas",
    "qtd_fatais_ciclistas",
    "qtd_cruzamentos",
    "densidade_cruzamentos_km2",
    "qtd_paradas_terminais_tp",
    "qtd_terminais_tp",
    "distancia_ciclovia_km",
    "populacao_total",
    "densidade_hab_km2",
    "pct_area_fcu",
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
    "pct_area_verde",
    "geometry",
]


class TestDatasetGoldPOA(unittest.TestCase):
    @classmethod
    def setUpClass(cls) -> None:
        if not GPKG_PATH.exists():
            raise unittest.SkipTest(f"Dataset não encontrado em {GPKG_PATH}.")
        cls.gdf = gpd.read_file(GPKG_PATH, layer="dataset_zonas_poa")

    def test_chaves_crs_e_geometrias(self) -> None:
        self.assertEqual(len(self.gdf), 3166)
        self.assertEqual(self.gdf.crs.to_epsg(), 31982)
        self.assertTrue(self.gdf["id_zona"].is_unique)
        self.assertEqual(int((~self.gdf.is_valid).sum()), 0)
        self.assertEqual(int(self.gdf.is_empty.sum()), 0)

    def test_colunas_obrigatorias_sem_nulos(self) -> None:
        for col in REQUIRED_NON_NULL:
            self.assertIn(col, self.gdf.columns, f"Coluna ausente: {col}")
            self.assertEqual(
                int(self.gdf[col].isna().sum()), 0, f"Nulos inesperados em {col}"
            )

    def test_conservacao_de_totais(self) -> None:
        # 100% dos acidentes e gravidade preservados
        self.assertEqual(int(self.gdf["qtd_acidentes_ciclistas"].sum()), 1549)
        self.assertEqual(int(self.gdf["indice_gravidade_total"].sum()), 1640)
        self.assertEqual(int(self.gdf["qtd_fatais_ciclistas"].sum()), 28)
        # População conservada > 99.5% após interpolação areal
        pop = float(self.gdf["populacao_total"].sum())
        self.assertGreater(pop, 1_325_000.0)
        self.assertLess(pop, 1_335_000.0)
        # Consistência interna da soma de polos geradores
        soma_polos = (
            self.gdf["qtd_escolas"]
            + self.gdf["qtd_saude_sus"]
            + self.gdf["qtd_assistencia"]
            + self.gdf["qtd_lazer_comercio"]
        )
        self.assertTrue((soma_polos == self.gdf["qtd_polos_geradores"]).all())

    def test_faixas_e_regras_de_filtro(self) -> None:
        self.assertTrue((self.gdf["pct_area_fcu"].between(0.0, 100.0)).all())
        self.assertTrue((self.gdf["pct_area_verde"].between(0.0, 100.0)).all())
        vuln = self.gdf["indice_vulnerabilidade_social"].dropna()
        self.assertTrue((vuln.between(0.0, 1.0)).all())
        # Regra do filtro rígido viavel_ml
        expected_viavel = (self.gdf["extensao_viaria_metros"] > 0) & (
            ~self.gdf["inviavel_relevo"]
        )
        self.assertTrue((self.gdf["viavel_ml"] == expected_viavel).all())
        # Coordenadas WGS84 dentro de Porto Alegre
        self.assertTrue(self.gdf["centroide_lat"].between(-30.30, -29.90).all())
        self.assertTrue(self.gdf["centroide_lon"].between(-51.35, -51.00).all())
        # Imputação IDW: 0 nulos dentro de viavel_ml e valores originais preservados
        viav = self.gdf.loc[self.gdf["viavel_ml"]]
        self.assertEqual(int(viav["declividade_media_pct_imputada"].isna().sum()), 0)
        orig_mask = self.gdf["declividade_media_pct"].notna()
        self.assertTrue(
            (
                self.gdf.loc[orig_mask, "declividade_media_pct_imputada"]
                == self.gdf.loc[orig_mask, "declividade_media_pct"]
            ).all()
        )
        valid_origens = {"original", "idw", "mediana_bairro", "mediana_global", "sem_vias"}
        self.assertTrue(set(self.gdf["declividade_origem"].unique()).issubset(valid_origens))

    def test_saidas_csv_e_geojson_consistentes(self) -> None:
        self.assertTrue(CSV_PATH.exists())
        self.assertTrue(GEOJSON_PATH.exists())
        df_csv = pd.read_csv(CSV_PATH)
        gdf_web = gpd.read_file(GEOJSON_PATH)
        self.assertEqual(len(df_csv), len(self.gdf))
        self.assertEqual(len(gdf_web), len(self.gdf))
        self.assertEqual(gdf_web.crs.to_epsg(), 4326)


if __name__ == "__main__":
    unittest.main()
