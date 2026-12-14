"""Testes automatizados da camada de Machine Learning (anti-leakage, treino, scoring e contrato)."""

from __future__ import annotations

import json
import unittest
from pathlib import Path

import numpy as np
import pandas as pd

from src.ml.eval_assertividade import (
    FEATURE_COLS,
    FORBIDDEN_ACCIDENT_COLS,
    LOG1P_COLS,
    build_preprocessor,
    load_viable_dataset,
    recall_at_top_k,
)
from src.ml.predict import (
    _format_single_reason,
    assign_priority_levels,
    compute_priority_scores,
)
from src.ml.train_mlflow import (
    SELECTED_FEATURES,
    audit_clusters_and_identify_priority,
    build_rf_pipeline,
    extract_priority_shap_values,
    get_feature_names_ordered,
    load_clustered_viable_data,
)

ROOT = Path(__file__).resolve().parents[1]
FINAL_ML_GEOJSON = ROOT / "data" / "4_gold" / "mapa_prioridade_poa.geojson"
WEB_FINAL_GEOJSON = ROOT / "web" / "public" / "data" / "mapa_prioridade_poa.geojson"


class TestMLAssertividade(unittest.TestCase):
    def test_sem_vazamento_de_colunas_de_acidente(self) -> None:
        overlap = set(FEATURE_COLS) & FORBIDDEN_ACCIDENT_COLS
        self.assertEqual(overlap, set(), f"Data leakage detectado: {overlap}")
        self.assertTrue(set(LOG1P_COLS).issubset(set(FEATURE_COLS)))

    def test_load_viable_dataset_e_preprocessador_sem_nan(self) -> None:
        df = load_viable_dataset()
        self.assertEqual(len(df), 2249)
        self.assertTrue(df["viavel_ml"].all())

        prep = build_preprocessor()
        X_transformed = prep.fit_transform(df[FEATURE_COLS])
        self.assertEqual(X_transformed.shape, (len(df), len(FEATURE_COLS)))
        self.assertFalse(np.isnan(X_transformed).any())
        self.assertFalse(np.isinf(X_transformed).any())

    def test_recall_at_top_k(self) -> None:
        y_true = np.array([1, 1, 0, 0, 0, 0, 0, 0, 0, 0])
        y_proba = np.array([0.95, 0.80, 0.70, 0.60, 0.50, 0.40, 0.30, 0.20, 0.10, 0.05])
        self.assertAlmostEqual(recall_at_top_k(y_true, y_proba, frac=0.20), 1.0)
        self.assertAlmostEqual(recall_at_top_k(y_true, y_proba, frac=0.10), 0.5)


class TestMLTrainAndPredict(unittest.TestCase):
    def test_selected_features_ortogonais_e_sem_colinearidade_obvia(self) -> None:
        self.assertEqual(len(SELECTED_FEATURES), 18)
        self.assertIn("declividade_media_pct_imputada", SELECTED_FEATURES)
        self.assertNotIn("declividade_media_pct", SELECTED_FEATURES)
        # Não duplica acidentes nem vulnerabilidade socioeconômica
        self.assertNotIn("qtd_acidentes_ciclistas", SELECTED_FEATURES)
        self.assertNotIn("renda_mediana_resp", SELECTED_FEATURES)
        self.assertNotIn("pct_area_fcu", SELECTED_FEATURES)
        self.assertEqual(set(get_feature_names_ordered()), set(SELECTED_FEATURES))

    def test_carga_clusters_e_guarda_rural(self) -> None:
        df = load_clustered_viable_data()
        self.assertEqual(len(df), 2249)
        audit = audit_clusters_and_identify_priority(df)
        self.assertGreaterEqual(len(audit.priority_cluster_ids), 1)
        # Nenhum cluster prioritário pode ter alerta crítico de perfil rural
        critical_alerts = [w for w in audit.warnings if w.startswith("ALERTA CRÍTICO")]
        self.assertEqual(critical_alerts, [])

        # Simula bug rural rotulado como Crítica e verifica disparo da guarda
        corrupted = df.head(20).copy()
        corrupted["cluster_id"] = 9
        corrupted["perfil_zona"] = "Crítica: Rural Falso"
        corrupted["is_rural"] = True
        corrupted["populacao_total"] = 20.0
        bad_audit = audit_clusters_and_identify_priority(corrupted)
        self.assertTrue(any(w.startswith("ALERTA CRÍTICO") for w in bad_audit.warnings))

    def test_pipeline_rf_e_extracao_shap_multiclasse(self) -> None:
        rng = np.random.default_rng(42)
        n = 40
        synth = pd.DataFrame({col: rng.uniform(0.0, 10.0, size=n) for col in SELECTED_FEATURES})
        y = np.array([0, 1, 2, 3] * 10)

        pipe = build_rf_pipeline(n_estimators=10, max_depth=4, min_samples_leaf=2)
        pipe.fit(synth, y)
        proba = pipe.predict_proba(synth)
        self.assertEqual(proba.shape, (n, 4))
        self.assertTrue(np.allclose(proba.sum(axis=1), 1.0))

        # Testa helper SHAP nos dois formatos possíveis (array 3D e lista de arrays 2D)
        classes = np.array([0, 1, 2, 3])
        sv_3d = rng.normal(size=(n, len(SELECTED_FEATURES), 4))
        summed_3d = extract_priority_shap_values(sv_3d, classes, [0, 3])
        self.assertEqual(summed_3d.shape, (n, len(SELECTED_FEATURES)))
        self.assertTrue(np.allclose(summed_3d, sv_3d[:, :, 0] + sv_3d[:, :, 3]))

        sv_list = [sv_3d[:, :, i] for i in range(4)]
        summed_list = extract_priority_shap_values(sv_list, classes, [0, 3])
        self.assertTrue(np.allclose(summed_3d, summed_list))

    def test_scoring_protecao_rural_e_faixas_percentis(self) -> None:
        df = pd.DataFrame(
            {
                "km_ciclovias_existentes": [0.0, 0.0, 0.5, 0.0, 0.2, 0.0, 1.0, 0.0, 0.0, 0.4],
                "distancia_ciclovia_km": [0.5, 1.8, 0.0, 6.5, 0.2, 1.5, 0.0, 0.8, 1.2, 0.3],
                "indice_gravidade_total": [18, 2, 0, 0, 5, 1, 0, 12, 3, 0],
                "densidade_hab_km2": [
                    15000.0,
                    9000.0,
                    2000.0,
                    15.0,
                    8000.0,
                    6000.0,
                    1500.0,
                    11000.0,
                    7000.0,
                    3000.0,
                ],
            }
        )
        probs = np.array([0.92, 0.90, 0.15, 0.10, 0.65, 0.55, 0.05, 0.88, 0.70, 0.20])
        scores = compute_priority_scores(df, probs)
        self.assertTrue((scores >= 0.0).all() and (scores <= 100.0).all())
        # Zona urbana densa com acidentes supera área rural vazia longe de ciclovias
        self.assertGreater(scores[0], scores[3])

        levels = assign_priority_levels(scores)
        self.assertEqual(len(levels), len(scores))
        self.assertIn("Crítica", levels)
        self.assertIn("Baixa", levels)

    def test_motivos_contextuais(self) -> None:
        medians = {"km_ciclovias_existentes": 0.0, "indice_vulnerabilidade_social": 0.30}
        self.assertEqual(
            _format_single_reason("km_ciclovias_existentes", 0.0, medians),
            "0 km de ciclovia na zona",
        )
        self.assertNotIn(
            "0 km",
            _format_single_reason("km_ciclovias_existentes", 0.45, medians),
        )
        self.assertEqual(
            _format_single_reason("indice_vulnerabilidade_social", 0.10, medians),
            "Baixa vulnerabilidade relativa",
        )

    def test_contrato_geojson_final_quando_exportado(self) -> None:
        if not FINAL_ML_GEOJSON.exists():
            self.skipTest("mapa_prioridade_poa.geojson ainda não exportado.")

        payload = json.loads(FINAL_ML_GEOJSON.read_text(encoding="utf-8"))
        features = payload.get("features", [])
        self.assertEqual(len(features), 3166)

        props = [f["properties"] for f in features]
        inviaveis_relevo = [p for p in props if p["inviavel_relevo"]]
        sem_malha = [p for p in props if p["extensao_viaria_metros"] == 0]
        viaveis = [p for p in props if p["viavel_ml"]]

        self.assertEqual(len(inviaveis_relevo), 41)
        self.assertEqual(len(sem_malha), 876)
        self.assertEqual(len(viaveis), 2249)

        for p in inviaveis_relevo:
            self.assertEqual(p["nivel_prioridade"], "Inviável - Relevo")
            self.assertEqual(float(p["score_prioridade"]), 0.0)
            self.assertEqual(int(p["cluster_id"]), -1)

        for p in sem_malha:
            self.assertEqual(p["nivel_prioridade"], "Sem Malha Viária")
            self.assertEqual(float(p["score_prioridade"]), 0.0)
            self.assertEqual(int(p["cluster_id"]), -1)

        criticas = [p for p in viaveis if p["nivel_prioridade"] == "Crítica"]
        self.assertGreaterEqual(len(criticas), 300)
        self.assertLessEqual(len(criticas), 400)
        self.assertTrue(WEB_FINAL_GEOJSON.exists())


if __name__ == "__main__":
    unittest.main()
