"""The same field before and after spraying, place by place.

Takes the last flight before the spraying and the last flight after it, and says
for each place that had weeds:

    still_there        a weed was found there again
    not_seen_again     every part of that spot was photographed and searched, and
                       nothing was found
    not_photographed   some of it was not, so nothing can be said

and for each place that has weeds only now:

    new                the spot was searched before, and nothing was found then
    unknown_before     it was not searched before

WHAT IT DOES NOT SAY
--------------------
* That a weed is dead. `not_seen_again` also covers a weed the detector missed
  this time, or one hidden under the crop. Only walking there settles it.
* Why a weed is still there. It may be resistant, missed by the sprayer, or have
  come up since.

A place that could go either way goes to the side that sends a person to look:
weeds a few metres apart cannot be told apart from the air, so a survivor beside
a dead one keeps both places on the list.
"""

from __future__ import annotations

from collections import Counter
from datetime import datetime
from statistics import median
from typing import Any, Iterable, Optional

import numpy as np

from ..geo.geofence import project_to_local
from .patches import (
    MAX_MERGE_M,
    UNKNOWN_ERROR_M,
    WALK_REACH_M,
    _latest_flight,
    _time,
    scouting_list,
    walking_order,
)

STATUSES = ("still_there", "not_seen_again", "not_photographed", "new", "unknown_before")
# From more than this much higher, weeds found the first time may be too small to see.
MAX_HEIGHT_RATIO = 1.25

_RIM = np.array([(0.0, 0.0)] + [(r * np.cos(a), r * np.sin(a)) for r in (0.5, 1.0)
                                for a in np.linspace(0, 2 * np.pi, 8, endpoint=False)])


def _seen_whole(pts: np.ndarray, radius: np.ndarray, rings: np.ndarray) -> np.ndarray:
    """Is the whole circle round each point inside the photos, taken together?

    `rings` is (photos, 4, 2): convex outlines, corners in order either way round.
    """
    out = np.zeros(len(pts), dtype=bool)
    if not len(rings):
        return out
    edge = np.roll(rings, -1, axis=1) - rings
    middle = rings.mean(axis=1)
    reach = np.hypot(*(rings - middle[:, None]).transpose(2, 0, 1)).max(axis=1)
    for i, (p, r) in enumerate(zip(pts, radius)):
        near = np.hypot(*(middle - p).T) <= reach + r
        if not near.any():
            continue
        to = (p + _RIM * r)[:, None, None, :] - rings[near]
        side = edge[near]
        turn = side[..., 0] * to[..., 1] - side[..., 1] * to[..., 0]
        inside = (turn >= 0).all(axis=2) | (turn <= 0).all(axis=2)
        out[i] = bool(inside.any(axis=1).all())
    return out


def _places(listing: dict, origin: tuple[float, float]) -> tuple[np.ndarray, np.ndarray]:
    """Centre in metres, and search radius, of each stop."""
    feats = listing["features"]
    if not feats:
        return np.empty((0, 2)), np.empty(0)
    lon, lat = np.array([f["geometry"]["coordinates"] for f in feats], dtype=float).T
    return project_to_local(lat, lon, origin), np.array([f["properties"]["search_radius_m"] for f in feats])


def compare_flights(rows: Iterable[dict], photos: Iterable[dict], *, sprayed: str,
                    field_id: Optional[str] = None, labels: Optional[set[str]] = None,
                    min_confidence: float = 0.0) -> dict:
    """Station detections and photo outlines -> GeoJSON of places, each with a status.

    `sprayed` is an ISO date or time. The places to walk to (`still_there`, `new`
    and `unknown_before`) carry a `stop` number in walking order.
    """
    when = _time(sprayed)
    if when is None:
        raise ValueError(f"sprayed must be an ISO date or time, got {sprayed!r}")

    # A flight is known by its photos as well as its weeds. After a perfect
    # spraying there are no weeds at all, and that flight matters most.
    timed: dict[str, list[tuple[datetime, dict]]] = {"before": [], "after": []}
    for kind, items, key in (("weed", rows, "mission_id"), ("photo", photos, "field_id")):
        for item in items:
            t = _time(item.get("ts"))
            if t is None or (field_id is not None and item.get(key) != field_id):
                continue
            timed["before" if t < when else "after"].append((t, {"kind": kind, "item": item}))

    out: dict[str, Any] = {"type": "FeatureCollection", "features": [], "sprayed": when.isoformat(),
                           "before": None, "after": None, "warnings": [],
                           "counts": dict.fromkeys(STATUSES, 0)}
    weeds: dict[str, list[dict]] = {}
    outlines: dict[str, list[list]] = {}
    for side, seen in timed.items():
        flight = _latest_flight(seen) if seen else []
        weeds[side] = [x["item"] for _, x in flight if x["kind"] == "weed"]
        searched = [x["item"] for _, x in flight if x["kind"] == "photo" and x["item"]["searched"]]
        outlines[side] = [p["ring"] for p in searched]
        heights = [p["height_m"] for p in searched if p.get("height_m")]
        if flight:
            out[side] = {"from": flight[0][0].isoformat(), "to": flight[-1][0].isoformat(),
                         "photos": len(searched),
                         "height_m": round(median(heights), 1) if heights else None}
    if out["before"] is None or out["after"] is None:
        return out
    low, high = out["before"]["height_m"], out["after"]["height_m"]
    if low and high and high > low * MAX_HEIGHT_RATIO:
        out["warnings"].append("flown_higher")

    was = scouting_list(weeds["before"], since=out["before"]["from"], labels=labels,
                        min_confidence=min_confidence)
    # Every sighting, however faint: the filter chooses which weeds to ask about,
    # and must not turn one seen again less clearly into one that is gone.
    now = scouting_list(weeds["after"], since=out["after"]["from"], labels=labels)
    everything = was["features"] + now["features"]
    if not everything:
        return out
    lon0, lat0 = np.mean([f["geometry"]["coordinates"] for f in everything], axis=0)
    origin = (float(lat0), float(lon0))
    old, old_r = _places(was, origin)
    new, new_r = _places(now, origin)

    def photographed(side: str, pts: np.ndarray, radius: np.ndarray) -> np.ndarray:
        corners = np.array(outlines[side], dtype=float).reshape(-1, 2)
        rings = project_to_local(corners[:, 0], corners[:, 1], origin).reshape(-1, 4, 2)
        # The photo's own place is no better known than an ordinary fix.
        return _seen_whole(pts, np.minimum(np.hypot(radius, UNKNOWN_ERROR_M), MAX_MERGE_M), rings)

    gap = np.hypot(old[:, None, 0] - new[None, :, 0], old[:, None, 1] - new[None, :, 1])
    same = gap <= np.clip(np.hypot(old_r[:, None], new_r[None, :]), WALK_REACH_M, MAX_MERGE_M)

    looked_again = photographed("after", old, old_r)
    looked_before = photographed("before", new, new_r)
    kept: list[tuple[dict, str, np.ndarray]] = []
    for i, f in enumerate(was["features"]):
        status = ("still_there" if same[i].any()
                  else "not_seen_again" if looked_again[i] else "not_photographed")
        kept.append((f, status, old[i]))
    for j, f in enumerate(now["features"]):
        if not same[:, j].any() and f["properties"]["confidence"] >= min_confidence:
            kept.append((f, "new" if looked_before[j] else "unknown_before", new[j]))

    walk = [k for k, (_, status, _) in enumerate(kept)
            if status in ("still_there", "new", "unknown_before")]
    order = walking_order(np.array([kept[k][2] for k in walk]).reshape(-1, 2))
    stop_of = {walk[k]: n for n, k in enumerate(order, start=1)}
    for k, (f, status, _) in enumerate(kept):
        p = f["properties"]
        out["features"].append({
            "type": "Feature", "id": f"place-{k + 1}", "geometry": f["geometry"],
            "properties": {"status": status, "stop": stop_of.get(k),
                           **{key: p[key] for key in ("label", "other_labels", "confidence",
                                                      "plants_at_least", "search_radius_m", "synthetic")}}})
    out["counts"].update(Counter(status for _, status, _ in kept))
    return out
