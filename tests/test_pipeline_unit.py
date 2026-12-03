"""Testes unitários puros do pipeline (sem depender de data/1_raw ou data/3_done)."""

from __future__ import annotations

import math
import tempfile
import unittest
from pathlib import Path

import geopandas as gpd
from shapely import GeometryCollection, LineString, Point, Polygon

from src.pipeline.aggregate_pillars import (
    BAIRRO_ALIAS,
    _count_points_within,
    _nearest_distance_m,
    _norm_text,
    _peso_fluxo_via,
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
