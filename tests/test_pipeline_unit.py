"""Testes unitários puros do pipeline (sem depender de data/1_raw ou data/3_done)."""

from __future__ import annotations

import math
import tempfile
import unittest
from pathlib import Path

import geopandas as gpd
import numpy as np
import pandas as pd
from shapely import GeometryCollection, LineString, Point, Polygon

from src.pipeline.aggregate_pillars import (
    BAIRRO_ALIAS,
    _count_points_within,
    _nearest_distance_m,
    _norm_text,
    _peso_fluxo_via,
    impute_slope_idw,
)
from src.pipeline.build_grid import _extract_polygonal, generate_hex_grid
from src.pipeline.preview_map import build_preview_html

CRS_METRIC = "EPSG:31982"


class TestBuildGridUnit(unittest.TestCase):
    def test_generate_hex_grid_area_e_tesselacao_exata(self) -> None:
        radius = 250.0
        expected_area = (3.0 * math.sqrt(3.0) / 2.0) * (radius**2)
        grid = generate_hex_grid((0.0, 0.0, 1000.0, 1000.0), radius_m=radius)

        self.assertGreater(len(grid), 0)
        self.assertEqual(grid.crs.to_epsg(), 31982)
        self.assertEqual(int((~grid.is_valid).sum()), 0)

        # Todos os hexágonos devem ter área exata igual à fórmula geométrica
        areas = grid.geometry.area
        self.assertAlmostEqual(float(areas.min()), expected_area, delta=1e-3)
        self.assertAlmostEqual(float(areas.max()), expected_area, delta=1e-3)

        # Sem sobreposição nem frestas: soma das áreas == área da união
        self.assertAlmostEqual(
            float(areas.sum()), float(grid.geometry.union_all().area), delta=1e-2
        )

    def test_extract_polygonal_limpa_colecoes_e_geometrias_invalidas(self) -> None:
        sq = Polygon([(0, 0), (10, 0), (10, 10), (0, 10)])
        line = LineString([(0, 0), (20, 20)])
        pt = Point(5, 5)
        coll = GeometryCollection([sq, line, pt])

        res = _extract_polygonal(coll)
        self.assertIsNotNone(res)
        self.assertEqual(res.geom_type, "Polygon")
        self.assertAlmostEqual(res.area, 100.0, delta=1e-6)

        # Geometria vazia ou só linha retorna None
        self.assertIsNone(_extract_polygonal(None))
        self.assertIsNone(_extract_polygonal(line))

        # Polígono em laço (auto-interseção) deve ser corrigido por make_valid
        bowtie = Polygon([(0, 0), (10, 10), (10, 0), (0, 10)])
        fixed = _extract_polygonal(bowtie)
        self.assertIsNotNone(fixed)
        self.assertTrue(fixed.is_valid)
        self.assertGreater(fixed.area, 0.0)


class TestAggregatePillarsUnit(unittest.TestCase):
    def test_norm_text_e_aliases_de_bairros(self) -> None:
        self.assertEqual(_norm_text("  Centro   Histórico "), "CENTRO HISTORICO")
        self.assertEqual(_norm_text("Menino-Deus"), "MENINO-DEUS")
        self.assertEqual(_norm_text(None), "")
        self.assertEqual(len(BAIRRO_ALIAS), 16)
        self.assertEqual(BAIRRO_ALIAS["CENTRO HISTORIC"], "CENTRO HISTORICO")
        self.assertEqual(BAIRRO_ALIAS["CEL AP BORGES"], "CORONEL APARICIO BORGES")

    def test_peso_fluxo_via_hierarquia_simples_e_composta(self) -> None:
        self.assertEqual(_peso_fluxo_via("trunk"), 4.0)
        self.assertEqual(_peso_fluxo_via("primary_link"), 3.0)
        self.assertEqual(_peso_fluxo_via("secondary primary"), 3.0)
        self.assertEqual(_peso_fluxo_via("busway"), 2.0)
        self.assertEqual(_peso_fluxo_via("residential"), 1.0)
        self.assertEqual(_peso_fluxo_via("path"), 0.0)
        self.assertEqual(_peso_fluxo_via("cycleway"), 0.0)
        self.assertEqual(_peso_fluxo_via(None), 0.0)

    def test_contagem_de_pontos_e_distancia_metrica(self) -> None:
        grid = gpd.GeoDataFrame(
            {
                "id_zona": ["POA_0001", "POA_0002"],
                "geometry": [
                    Polygon([(0, 0), (100, 0), (100, 100), (0, 100)]),
                    Polygon([(200, 0), (300, 0), (300, 100), (200, 100)]),
                ],
            },
            crs=CRS_METRIC,
        )
        pts = gpd.GeoDataFrame(
            {"geometry": [Point(50, 50), Point(60, 60), Point(500, 500)]},
            crs=CRS_METRIC,
        )

        counts = _count_points_within(grid, pts, "qtd")
        self.assertEqual(counts.tolist(), [2, 0])

        dists = _nearest_distance_m(grid.geometry.centroid, pts.iloc[[0]])
        self.assertAlmostEqual(float(dists[0]), 0.0, delta=0.1)
        self.assertAlmostEqual(float(dists[1]), 200.0, delta=0.1)

    def test_impute_slope_idw_e_fallbacks(self) -> None:
        # 5 hexágonos sintéticos: 2 medidos próximos, 1 ausente no meio (IDW),
        # 1 ausente isolado (> 1km -> mediana_bairro) e 1 sem vias (permanece NaN)
        polys = [
            Polygon([(0, 0), (100, 0), (100, 100), (0, 100)]),
            Polygon([(200, 0), (300, 0), (300, 100), (200, 100)]),
            Polygon([(100, 0), (200, 0), (200, 100), (100, 100)]),
            Polygon([(5000, 0), (5100, 0), (5100, 100), (5000, 100)]),
            Polygon([(6000, 0), (6100, 0), (6100, 100), (6000, 100)]),
        ]
        grid = gpd.GeoDataFrame(
            {
                "id_zona": [f"POA_000{i}" for i in range(1, 6)],
                "bairro_referencia": ["Centro", "Centro", "Centro", "Centro", "Ilha"],
                "geometry": polys,
            },
            crs=CRS_METRIC,
        )
        slope = pd.Series([2.0, 6.0, np.nan, np.nan, np.nan])
        has_roads = pd.Series([True, True, True, True, False])

        imp, orig = impute_slope_idw(grid, slope, has_roads, k=6, max_radius_m=1000.0)
        # Originais preservados intactos
        self.assertEqual(imp[0], 2.0)
        self.assertEqual(imp[1], 6.0)
        self.assertEqual(orig[0], "original")
        self.assertEqual(orig[1], "original")
        # Ponto equidistante entre 2.0 e 6.0 -> média exata 4.0 via IDW
        self.assertAlmostEqual(float(imp[2]), 4.0, delta=1e-2)
        self.assertEqual(orig[2], "idw")
        # Ponto isolado (> 1km) cai no fallback mediana do bairro (mediana de [2, 6, 4] = 4.0)
        self.assertAlmostEqual(float(imp[3]), 4.0, delta=1e-2)
        self.assertEqual(orig[3], "mediana_bairro")
        # Zona sem vias permanece NaN com origem 'sem_vias'
        self.assertTrue(np.isnan(imp[4]))
        self.assertEqual(orig[4], "sem_vias")


class TestPreviewMapUnit(unittest.TestCase):
    def test_build_preview_html_gera_pagina_valida(self) -> None:
        sample = gpd.GeoDataFrame(
            {
                "id_zona": ["POA_0001", "POA_0002"],
                "bairro_referencia": ["Centro Histórico", "Independência"],
                "viavel_ml": [True, False],
                "inviavel_relevo": [False, True],
                "is_rural": [False, False],
                "indice_gravidade_total": [15, 0],
                "qtd_acidentes_ciclistas": [10, 0],
                "populacao_total": [2500.0, 120.0],
                "qtd_paradas_terminais_tp": [8, 0],
                "km_ciclovias_existentes": [0.0, 0.0],
                "declividade_media_pct": [2.5, 11.2],
                "geometry": [
                    Polygon(
                        [
                            (480000, 6677000),
                            (480250, 6677000),
                            (480250, 6677250),
                            (480000, 6677250),
                        ]
                    ),
                    Polygon(
                        [
                            (480300, 6677000),
                            (480550, 6677000),
                            (480550, 6677250),
                            (480300, 6677250),
                        ]
                    ),
                ],
            },
            crs=CRS_METRIC,
        )

        with tempfile.TemporaryDirectory() as tmp:
            in_path = Path(tmp) / "sample.gpkg"
            out_path = Path(tmp) / "preview.html"
            sample.to_file(in_path, driver="GPKG")

            result = build_preview_html(in_path, out_path)
            self.assertTrue(result.exists())
            html = result.read_text(encoding="utf-8")
            self.assertIn("leaflet.js", html)
            self.assertIn("POA_0001", html)
            self.assertIn("Centro Histórico", html)
            self.assertIn("indice_gravidade_total", html)


if __name__ == "__main__":
    unittest.main()
