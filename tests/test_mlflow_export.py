from __future__ import annotations

import json
import tempfile
import unittest
from pathlib import Path
from types import SimpleNamespace
from unittest.mock import patch

from src.ml.export_mlflow_summary import build_summary


class TestMlflowSummaryExport(unittest.TestCase):
    def test_exports_runs_metrics_and_only_approved_cluster_fields(self) -> None:
        cluster_artifact = {
            "clusters": [
                {
                    "cluster_id": 2,
                    "name": "Perfil ilustrativo",
                    "count": 18,
                    "profile": {"seguranca": 0.72, "invalid": float("nan")},
                    "feature_importance": [
                        {"feature": "indice_gravidade_total", "importance": 0.8},
                        {"feature": "invalid", "importance": float("inf")},
                    ],
                    "private_path": "/Users/private/model.pkl",
                }
            ],
            "private_metadata": "must not be exported",
        }
        with tempfile.TemporaryDirectory() as temporary_directory:
            artifact_path = Path(temporary_directory) / "summary.json"
            artifact_path.write_text(json.dumps(cluster_artifact), encoding="utf-8")

            run = SimpleNamespace(
                info=SimpleNamespace(
                    run_id="run-1",
                    run_name="KMeans demo",
                    status="FINISHED",
                    start_time=1_765_000_000_000,
                    end_time=1_765_000_010_000,
                ),
                data=SimpleNamespace(
                    params={"algorithm": "K-Means", "n_clusters": "4"},
                    metrics={"silhouette_score": 0.42, "invalid_metric": float("nan")},
                ),
            )
            client = SimpleNamespace(
                get_experiment_by_name=lambda name: SimpleNamespace(experiment_id="exp-1")
                if name == "01_clusterizacao_pilares"
                else None,
                search_runs=lambda experiment_ids: [run],
                list_artifacts=lambda run_id: [SimpleNamespace(path="web_summary.json")],
                download_artifacts=lambda run_id, path: str(artifact_path),
            )

            with patch("src.ml.export_mlflow_summary.datetime") as mock_datetime:
                mock_datetime.now.return_value.isoformat.return_value = "2026-12-04T00:00:00+00:00"
                result = build_summary(client)

        self.assertEqual(result["schema_version"], 1)
        self.assertEqual(result["source"], "mlflow")
        self.assertEqual(len(result["experiments"]), 1)
        exported_run = result["experiments"][0]["runs"][0]
        self.assertEqual(exported_run["metrics"], {"silhouette_score": 0.42})
        self.assertEqual(exported_run["params"]["algorithm"], "K-Means")
        self.assertEqual(exported_run["clusters"][0]["profile"], {"seguranca": 0.72})
        self.assertEqual(
            exported_run["clusters"][0]["feature_importance"],
            [{"feature": "indice_gravidade_total", "importance": 0.8}],
        )
        self.assertNotIn("private_path", exported_run["clusters"][0])
        self.assertNotIn("private_metadata", result)

    def test_exports_empty_experiments_and_runs_without_artifact(self) -> None:
        run = SimpleNamespace(
            info=SimpleNamespace(
                run_id="run-2",
                run_name=None,
                status="RUNNING",
                start_time=None,
                end_time=None,
            ),
            data=SimpleNamespace(params={}, metrics={}),
        )
        client = SimpleNamespace(
            get_experiment_by_name=lambda name: SimpleNamespace(experiment_id="exp-1")
            if name == "01_clusterizacao_pilares"
            else None,
            search_runs=lambda experiment_ids: [run],
            list_artifacts=lambda run_id: [],
        )

        result = build_summary(client)
        exported_run = result["experiments"][0]["runs"][0]

        self.assertEqual(exported_run["name"], "run-2")
        self.assertIsNone(exported_run["start_time"])
        self.assertEqual(exported_run["clusters"], [])
        self.assertEqual(exported_run["metrics"], {})


if __name__ == "__main__":
    unittest.main()