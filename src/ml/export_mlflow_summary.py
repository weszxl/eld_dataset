"""Export approved MLflow run metadata for the static models dashboard."""

from __future__ import annotations

import argparse
import json
import math
import sqlite3
from datetime import UTC, datetime
from pathlib import Path
from typing import Any
from urllib.parse import unquote

SCHEMA_VERSION = 1
EXPERIMENT_NAMES = (
        "01_clusterizacao_pilares",
        "02_assertividade_externa_risco",
        "03_rf_explicativo_clusters",
        "Projeto_2_Segmentacao_Cicloviaria_POA",
)
PUBLIC_SUMMARY_ARTIFACT = "web_summary.json"


def _iso_timestamp(timestamp_ms: int | None) -> str | None:
    if timestamp_ms is None:
        return None
    return datetime.fromtimestamp(timestamp_ms / 1000, tz=UTC).isoformat()


def _finite_number(value: Any) -> float | None:
    if isinstance(value, bool) or not isinstance(value, (int, float)):
        return None
    number = float(value)
    return number if math.isfinite(number) else None


def _read_public_summary(client: Any, run_id: str) -> list[dict[str, Any]]:
    artifacts = client.list_artifacts(run_id)
    if not any(item.path == PUBLIC_SUMMARY_ARTIFACT for item in artifacts):
        return []

    artifact_path = Path(client.download_artifacts(run_id, PUBLIC_SUMMARY_ARTIFACT))
    payload = json.loads(artifact_path.read_text(encoding="utf-8"))
    clusters = payload.get("clusters", [])
    if not isinstance(clusters, list):
        return []

    public_clusters = []
    for cluster in clusters:
        if not isinstance(cluster, dict):
            continue
        profile = cluster.get("profile", {})
        feature_importance = cluster.get("feature_importance", [])
        if not isinstance(profile, dict) or not isinstance(feature_importance, list):
            continue

        safe_profile = {
            str(name): number
            for name, value in profile.items()
            if (number := _finite_number(value)) is not None
        }
        safe_importance = []
        for item in feature_importance:
            if not isinstance(item, dict) or not isinstance(item.get("feature"), str):
                continue
            importance = _finite_number(item.get("importance"))
            if importance is not None:
                safe_importance.append({"feature": item["feature"], "importance": importance})

        count = cluster.get("count")
        if isinstance(count, bool) or not isinstance(count, int) or count < 0:
            count = None
        cluster_id = cluster.get("cluster_id")
        if not isinstance(cluster_id, (str, int)) or isinstance(cluster_id, bool):
            continue

        public_cluster: dict[str, Any] = {
            "cluster_id": str(cluster_id),
            "name": cluster.get("name") if isinstance(cluster.get("name"), str) else None,
            "count": count,
            "profile": safe_profile,
        }
        if safe_importance:
            public_cluster["feature_importance"] = safe_importance
        public_clusters.append(public_cluster)
    return public_clusters


def build_summary(client: Any) -> dict[str, Any]:
    """Build a browser-safe summary from the configured MLflow experiments."""
    experiments = []
    for name in EXPERIMENT_NAMES:
        experiment = client.get_experiment_by_name(name)
        if experiment is None:
            continue

        runs = []
        for run in client.search_runs([experiment.experiment_id]):
            metrics = {
                key: number
                for key, value in run.data.metrics.items()
                if (number := _finite_number(value)) is not None
            }
            run_id = str(run.info.run_id)
            runs.append(
                {
                    "run_id": run_id,
                    "name": run.info.run_name or run_id,
                    "status": run.info.status,
                    "start_time": _iso_timestamp(run.info.start_time),
                    "end_time": _iso_timestamp(run.info.end_time),
                    "params": {str(key): str(value) for key, value in run.data.params.items()},
                    "metrics": metrics,
                    "clusters": _read_public_summary(client, run_id),
                }
            )

        runs.sort(key=lambda item: item["start_time"] or "")
        experiments.append({"name": name, "runs": runs})

    return {
        "schema_version": SCHEMA_VERSION,
        "source": "mlflow",
        "generated_at": datetime.now(UTC).isoformat(),
        "experiments": experiments,
    }


def build_sqlite_summary(tracking_uri: str) -> dict[str, Any]:
    """Build a browser-safe summary directly from a local SQLite tracking store."""
    prefix = "sqlite:///"
    if not tracking_uri.startswith(prefix):
        raise ValueError("The SQLite fallback requires a sqlite:/// tracking URI.")

    raw_path = unquote(tracking_uri[len(prefix):].split("?", 1)[0])
    database_path = Path(raw_path)
    if not database_path.is_absolute():
        database_path = Path.cwd() / database_path
    sqlite_uri = f"file:{database_path.resolve().as_posix()}?mode=ro"
    placeholders = ",".join("?" for _ in EXPERIMENT_NAMES)

    with sqlite3.connect(sqlite_uri, uri=True) as connection:
        connection.row_factory = sqlite3.Row
        experiment_rows = connection.execute(
            f"SELECT experiment_id, name FROM experiments "
            f"WHERE name IN ({placeholders}) AND lifecycle_stage = 'active' "
            "ORDER BY experiment_id",
            EXPERIMENT_NAMES,
        ).fetchall()
        experiments = []
        for experiment in experiment_rows:
            run_rows = connection.execute(
                "SELECT run_uuid, name, status, start_time, end_time FROM runs "
                "WHERE experiment_id = ? AND lifecycle_stage = 'active' "
                "ORDER BY start_time",
                (experiment["experiment_id"],),
            ).fetchall()
            runs = []
            for run in run_rows:
                run_id = str(run["run_uuid"])
                params = connection.execute(
                    "SELECT key, value FROM params WHERE run_uuid = ? ORDER BY key",
                    (run_id,),
                ).fetchall()
                metric_rows = connection.execute(
                    "SELECT key, value FROM metrics WHERE run_uuid = ? ORDER BY timestamp",
                    (run_id,),
                ).fetchall()
                metrics = {
                    row["key"]: number
                    for row in metric_rows
                    if (number := _finite_number(row["value"])) is not None
                }
                runs.append(
                    {
                        "run_id": run_id,
                        "name": run["name"] or run_id,
                        "status": run["status"],
                        "start_time": _iso_timestamp(run["start_time"]),
                        "end_time": _iso_timestamp(run["end_time"]),
                        "params": {row["key"]: str(row["value"]) for row in params},
                        "metrics": metrics,
                        "clusters": [],
                    }
                )
            experiments.append({"name": experiment["name"], "runs": runs})

    return {
        "schema_version": SCHEMA_VERSION,
        "source": "mlflow",
        "generated_at": datetime.now(UTC).isoformat(),
        "experiments": experiments,
    }


def main() -> None:
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument(
        "--tracking-uri",
        default=None,
        help="MLflow tracking URI (defaults to the MLflow environment configuration).",
    )
    parser.add_argument(
        "--output",
        type=Path,
        default=Path("web/public/data/modelos.json"),
        help="Destination JSON file (default: web/public/data/modelos.json).",
    )
    args = parser.parse_args()

    try:
        from mlflow.tracking import MlflowClient
    except ImportError as error:
        if not args.tracking_uri or not args.tracking_uri.startswith("sqlite:///"):
            parser.error(
                "MLflow is optional; install it with `python -m pip install mlflow` "
                "or pass a local sqlite:/// tracking URI."
            )
        payload = build_sqlite_summary(args.tracking_uri)
    else:
        client = MlflowClient(tracking_uri=args.tracking_uri)
        payload = build_summary(client)

    args.output.parent.mkdir(parents=True, exist_ok=True)
    args.output.write_text(json.dumps(payload, ensure_ascii=False, indent=2) + "\n", encoding="utf-8")


if __name__ == "__main__":
    main()