"""Optional per-installation overrides. Never embed these data in the web bundle."""
import json
import os
from pathlib import Path

DATA = Path(__file__).resolve().parent / ".docatlas"


def read_local(filename):
    try:
        value = json.loads((DATA / filename).read_text(encoding="utf-8-sig"))
    except (OSError, ValueError):
        return {}
    return value if isinstance(value, dict) else {}


SITE = read_local("site.json")
ONEDRIVE = Path(os.getenv("DOCATLAS_ONEDRIVE") or os.getenv("OneDriveCommercial")
                or SITE.get("onedrive") or os.getenv("OneDrive") or Path.home() / "OneDrive")
