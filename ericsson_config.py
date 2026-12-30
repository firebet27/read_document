"""Inspect the local configuration export manifest without exposing its raw data."""

from __future__ import annotations

import json
import os
from datetime import datetime
from pathlib import Path

from local_config import SITE, read_local

EXPORT_SUBDIR = Path(SITE.get("export_subdir", "Data/Ericsson"))
REMOTE_ONLY = 0x1000 | 0x40000 | 0x400000
DATASETS = SITE.get("datasets", {
    "license": "License", "hardware": "Phần cứng", "alarms": "Cảnh báo",
})


def overview():
    raw = read_local("ericsson-overview.json")
    result = {}
    if isinstance(raw.get("url"), str) and raw["url"].startswith("https://"):
        result["url"] = raw["url"]
    if isinstance(raw.get("date"), str):
        result["date"] = raw["date"]
    figures, provinces = raw.get("figures"), raw.get("provinces")
    if isinstance(figures, list):
        result["figures"] = [row for row in figures if isinstance(row, list) and len(row) == 3
                             and isinstance(row[0], str) and type(row[1]) is int and isinstance(row[2], str)]
    if isinstance(provinces, list):
        keys = ("sites", "cells", "license", "unlock")
        result["provinces"] = [
            {field: row[field] for field in ("name", "region", *keys)}
            for row in provinces if isinstance(row, dict)
            and all(isinstance(row.get(k), str) for k in ("name", "region"))
            and all(type(row.get(k)) in (int, float) for k in keys)
        ]
    return result


def manifest_candidates() -> list[Path]:
    override = os.getenv("DOCATLAS_ERICSSON_EXPORT")
    if override:
        return [Path(override).expanduser() / "manifest.json"]
    roots = [Path(os.environ[name]) for name in (
        "OneDriveConsumer", "OneDrive", "OneDriveCommercial"
    ) if os.environ.get(name)]
    roots.append(Path.home() / "OneDrive")
    return list(dict.fromkeys(root / EXPORT_SUBDIR / "manifest.json" for root in roots))


def export_status() -> dict:
    pending_sync = invalid = False
    for manifest in manifest_candidates():
        try:
            stat = manifest.stat()
            if getattr(stat, "st_file_attributes", 0) & REMOTE_ONLY:
                pending_sync = True
                continue
            if not manifest.is_file() or stat.st_size > 4 * 1024 * 1024:
                invalid = True
                continue
            data = json.loads(manifest.read_text(encoding="utf-8-sig"))
        except FileNotFoundError:
            continue
        except (OSError, ValueError):
            invalid = True
            continue
        if not isinstance(data, dict) or data.get("schema") != SITE.get("export_schema", "ericsson/1"):
            invalid = True
            continue
        generated = data.get("generatedAt")
        try:
            datetime.fromisoformat(generated)
        except (TypeError, ValueError):
            generated = None
        datasets = data.get("datasets")
        if not isinstance(datasets, list):
            invalid = True
            continue
        by_id = {}
        for item in datasets:
            if not isinstance(item, dict):
                continue
            key, count = item.get("id"), item.get("rowCount")
            if isinstance(key, str) and key in DATASETS and type(count) is int and count >= 0:
                by_id[key] = count
        return {
            "state": "ready",
            "generated_at": generated,
            "datasets": [
                {"label": label, "rows": by_id[key]}
                for key, label in DATASETS.items() if key in by_id
            ],
        }
    state = "online-only" if pending_sync else "unreadable" if invalid else "missing"
    return {"state": state, "generated_at": None, "datasets": []}
