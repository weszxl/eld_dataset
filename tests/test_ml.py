"""Testes automatizados da camada de Machine Learning (anti-leakage e pré-processamento)."""

from __future__ import annotations

import unittest

import numpy as np

from src.ml.eval_assertividade import (
    FEATURE_COLS,
    FORBIDDEN_ACCIDENT_COLS,
    LOG1P_COLS,
    build_preprocessor,
    load_viable_dataset,
    recall_at_top_k,
)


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


if __name__ == "__main__":
    unittest.main()
