"""Write the answers the website's field planner must reproduce.

    python scripts/planner_fixture.py

The planner in apps/web/src/lib/planner.ts is a port of `agri_edge.geo.coverage`. This
runs the Python original on a few fields and saves the results; a web test compares the
port with them, and tests/test_planner_fixture.py fails if this file goes stale.
"""

from __future__ import annotations

import json
from pathlib import Path

import numpy as np

from agri_edge.geo.coverage import best_heading, plan_coverage
from agri_edge.geo.geofence import project_to_local

OUT = Path(__file__).resolve().parents[1] / "apps" / "web" / "tests" / "fixtures" / "planner.json"

# (lat, lon) corners. The outlines are drawn for the test and belong to no farm.
FIELDS = {
    "quarter": [(50.40, -104.11), (50.40, -104.0987), (50.4072, -104.0987), (50.4072, -104.11)],
    "slanted strip": [(45.600, -72.900), (45.612, -72.888), (45.611, -72.885), (45.599, -72.897)],
    "L shape": [(51.600, -113.310), (51.600, -113.298), (51.604, -113.298), (51.604, -113.304),
                (51.608, -113.304), (51.608, -113.310)],
}
SWATH_M = 40.0
OVERLAP = 0.2


def build() -> dict:
    cases = []
    for name, ring in FIELDS.items():
        lats, lons = zip(*ring)
        origin = (float(np.mean(lats)), float(np.mean(lons)))
        local = project_to_local(lats, lons, origin)
        heading = best_heading(local, SWATH_M, OVERLAP)
        plan = plan_coverage(local, SWATH_M, OVERLAP, heading)
        cases.append({
            "name": name,
            "ring": [list(p) for p in ring],
            "heading_deg": heading,
            "area_ha": round(plan.area_ha, 4),
            "lines": [[round(v, 3) for v in (*ln.start, *ln.end)] for ln in plan.lines],
            "total_distance_m": round(plan.total_distance_m, 2),
            "duration_s": round(plan.estimate_duration_s(5.0), 2),
        })
    return {"swath_m": SWATH_M, "overlap": OVERLAP, "speed_ms": 5.0, "cases": cases}


if __name__ == "__main__":
    OUT.parent.mkdir(parents=True, exist_ok=True)
    OUT.write_text(json.dumps(build(), indent=1) + "\n", encoding="utf-8", newline="\n")
    print(OUT)
