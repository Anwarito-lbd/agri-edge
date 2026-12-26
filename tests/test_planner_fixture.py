"""The website's field planner is tested against a saved copy of the Python planner's answers."""

import importlib.util
import json
from pathlib import Path

ROOT = Path(__file__).resolve().parents[1]


def test_saved_answers_are_current():
    """If this fails, run `python scripts/planner_fixture.py` and rerun the web tests."""
    spec = importlib.util.spec_from_file_location("planner_fixture", ROOT / "scripts" / "planner_fixture.py")
    module = importlib.util.module_from_spec(spec)
    spec.loader.exec_module(module)
    saved = json.loads(module.OUT.read_text(encoding="utf-8"))
    assert saved == json.loads(json.dumps(module.build()))
