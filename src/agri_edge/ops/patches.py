"""From detections to a list of places to walk to, in a sensible order.

Survey photos overlap on purpose, so one weed is detected in several of them and
lands a metre or three apart each time. A person needs the opposite of that: one
stop per place, how far around it to look, and an order that does not cross the
field twice.

WHAT A STOP IS
--------------
A place, not a plant. Detections closer together than their position errors
cannot be told apart from the air, and once standing there a person sees them
all. `plants_at_least` is the most seen in any single photo, which is the one
count overlap cannot inflate.

WHAT IT DOES NOT SAY
--------------------
* That a weed is alive, or resistant. That needs the walk.
* That a weed seen last time and missing now has died. It may not have been
  photographed; the station does not yet know which ground each photo covered.
* The walk is in straight lines. It does not know about sloughs or fences.
"""

from __future__ import annotations

import math
import xml.etree.ElementTree as ET
from collections import Counter
from datetime import datetime, timedelta, timezone
from typing import Any, Iterable, Optional

import numpy as np

from ..geo.geofence import project_to_local
from ..geo.georeference import local_to_geographic

# Seen from where you stand: closer than this is the same stop however good the fix.
WALK_REACH_M = 3.0
# However poor the fix, never merge weeds further apart than this.
MAX_MERGE_M = 8.0
# For a detection that arrived without an error estimate: an ordinary GNSS fix.
UNKNOWN_ERROR_M = 3.0
# A longer pause than this between photos means another flight, not a battery swap.
FLIGHT_GAP = timedelta(hours=2)
# Improving the route takes a distance matrix; above this keep the first route.
MAX_IMPROVED_STOPS = 500


def _time(value: Any) -> Optional[datetime]:
    try:
        t = datetime.fromisoformat(str(value).replace("Z", "+00:00"))
    except ValueError:
        return None
    return t if t.tzinfo else t.replace(tzinfo=timezone.utc)


def _error_m(row: dict) -> float:
    try:
        e = float(row.get("position_error_m"))  # type: ignore[arg-type]
    except (TypeError, ValueError):
        return UNKNOWN_ERROR_M
    return e if math.isfinite(e) and e >= 0 else UNKNOWN_ERROR_M


def _latest_flight(rows: list[tuple[datetime, dict]]) -> list[tuple[datetime, dict]]:
    rows = sorted(rows, key=lambda r: r[0])
    first = len(rows) - 1
    while first > 0 and rows[first][0] - rows[first - 1][0] <= FLIGHT_GAP:
        first -= 1
    return rows[max(0, first):]


def _group(pts: np.ndarray, err: np.ndarray) -> list[list[int]]:
    """Members of each stop. Best-placed detections first, each joining the
    nearest stop within reach of its CENTRE -- not of any member, which would
    chain a strip of weeds along a fence line into one point."""
    centres = np.empty((len(pts), 2))
    best = np.empty(len(pts))           # error of the best fix in the stop
    weight = np.zeros(len(pts))
    members: list[list[int]] = []
    for i in np.argsort(err, kind="stable"):
        n = len(members)
        d = np.hypot(*(centres[:n] - pts[i]).T)
        within = d <= np.clip(np.hypot(best[:n], err[i]), WALK_REACH_M, MAX_MERGE_M)
        if within.any():
            k = int(np.argmin(np.where(within, d, np.inf)))
            members[k].append(int(i))
        else:
            k = n
            members.append([int(i)])
            centres[k], best[k] = 0.0, err[i]
        w = 1.0 / max(float(err[i]), 0.1) ** 2
        centres[k] = (centres[k] * weight[k] + pts[i] * w) / (weight[k] + w)
        weight[k] += w
    return members


def walking_order(pts: np.ndarray, start: Optional[tuple[float, float]] = None) -> list[int]:
    """Indices of `pts` (metres) in the order to visit them.

    Nearest stop first, then uncross the route (2-opt) until nothing improves.
    Without a `start`, begins at the stop furthest from the middle, so the walk
    comes in from an edge.
    """
    n = len(pts)
    if n == 0:
        return []
    if start is None:
        first = int(np.argmax(np.hypot(*(pts - pts.mean(axis=0)).T)))
        nodes, route = pts, [first]
    else:
        nodes, route = np.vstack([pts, start]), [n]
    left = np.ones(len(nodes), dtype=bool)
    left[route[0]] = False
    while left.any():
        d = np.where(left, np.hypot(*(nodes - nodes[route[-1]]).T), np.inf)
        route.append(int(np.argmin(d)))
        left[route[-1]] = False

    if 3 < len(route) <= MAX_IMPROVED_STOPS:
        dist = np.hypot(nodes[:, None, 0] - nodes[None, :, 0], nodes[:, None, 1] - nodes[None, :, 1])
        r = np.array(route)
        for _ in range(50):
            improved = False
            for i in range(len(r) - 2):
                # Reverse r[i+1..j]. The walk is open: the last stop has no next.
                j = np.arange(i + 2, len(r))
                nxt = np.minimum(j + 1, len(r) - 1)
                has_next = j + 1 < len(r)
                old = dist[r[i], r[i + 1]] + np.where(has_next, dist[r[j], r[nxt]], 0.0)
                new = dist[r[i], r[j]] + np.where(has_next, dist[r[i + 1], r[nxt]], 0.0)
                k = int(np.argmax(old - new))
                if old[k] - new[k] > 1e-6:
                    r[i + 1:j[k] + 1] = r[i + 1:j[k] + 1][::-1].copy()
                    improved = True
            if not improved:
                break
        route = [int(x) for x in r]
    return route if start is None else route[1:]


def scouting_list(rows: Iterable[dict], *, field_id: Optional[str] = None,
                  since: Optional[str] = None, labels: Optional[set[str]] = None,
                  min_confidence: float = 0.0,
                  start: Optional[tuple[float, float]] = None) -> dict:
    """Station detection rows -> GeoJSON of stops, in walking order.

    Without `since`, only the latest flight counts: the one before spraying is
    full of weeds that are now dead. `start` is (lat, lon) of the person.
    """
    cutoff = None
    if since is not None:
        cutoff = _time(since)
        if cutoff is None:
            raise ValueError(f"since must be an ISO date or time, got {since!r}")
    timed: list[tuple[datetime, dict]] = []
    for r in rows:
        t = _time(r.get("ts"))
        if (t is None or r.get("lat") is None or r.get("lon") is None
                or (field_id is not None and r.get("mission_id") != field_id)
                or (cutoff is not None and t < cutoff)):
            continue
        timed.append((t, r))
    # The flight is chosen before the label filters: "no kochia this time" must
    # not fall back to the kochia of the flight before.
    if cutoff is None:
        timed = _latest_flight(timed)
    flight = ({"from": min(t for t, _ in timed).isoformat(), "to": max(t for t, _ in timed).isoformat()}
              if timed else None)
    dets = [r for _, r in timed
            if (labels is None or r.get("label") in labels)
            and float(r.get("confidence") or 0.0) >= min_confidence]
    out: dict[str, Any] = {"type": "FeatureCollection", "features": [], "count": 0,
                           "detections": len(dets), "flight": flight, "walk_m": 0}
    if not dets:
        return out

    lats = np.array([float(r["lat"]) for r in dets])
    lons = np.array([float(r["lon"]) for r in dets])
    origin = (float(lats.mean()), float(lons.mean()))
    pts = project_to_local(lats, lons, origin)
    err = np.array([_error_m(r) for r in dets])

    groups = _group(pts, err)
    w = 1.0 / np.maximum(err, 0.1) ** 2
    centres = np.array([np.average(pts[g], axis=0, weights=w[g]) for g in groups])
    begin = None if start is None else tuple(project_to_local([start[0]], [start[1]], origin)[0])
    order = walking_order(centres, begin)

    here = begin
    walked = 0.0
    for stop, k in enumerate(order, start=1):
        g, c = groups[k], centres[k]
        leg = 0.0 if here is None else math.dist(here, c)
        walked += leg
        here = tuple(c)
        votes: Counter[str] = Counter()
        for i in g:
            votes[str(dets[i].get("label") or "unknown")] += float(dets[i].get("confidence") or 0.0)  # type: ignore[assignment]
        names = [name for name, _ in votes.most_common()]
        photos = Counter((dets[i].get("vehicle_id"), dets[i].get("frame_id"), dets[i].get("ts")) for i in g)
        lat, lon = local_to_geographic(float(c[1]), float(c[0]), origin)
        out["features"].append({
            "type": "Feature", "id": f"stop-{stop}",
            "geometry": {"type": "Point", "coordinates": [round(lon, 7), round(lat, 7)]},
            "properties": {
                "stop": stop,
                "label": names[0],
                "other_labels": names[1:],
                "confidence": round(max(float(dets[i].get("confidence") or 0.0) for i in g), 3),
                "photos": len(photos),
                "plants_at_least": max(photos.values()),
                # The best fix, not an average: photos seconds apart share one
                # GNSS offset, so repeats do not bring the truth closer.
                "search_radius_m": round(max(float(err[g].min()),
                                             float(np.hypot(*(pts[g] - c).T).max())), 1),
                "leg_m": round(leg),
                "synthetic": any(bool(dets[i].get("synthetic")) for i in g),
            }})
    out["count"] = len(order)
    out["walk_m"] = round(walked)
    return out


def patches_gpx(listing: dict) -> bytes:
    """The same list for a phone or handheld GPS: a pin per stop, and the route."""
    ns = "http://www.topografix.com/GPX/1/1"
    ET.register_namespace("", ns)
    gpx = ET.Element(f"{{{ns}}}gpx", {"version": "1.1", "creator": "agri-edge"})

    def point(parent: ET.Element, tag: str, feature: dict) -> None:
        lon, lat = feature["geometry"]["coordinates"]
        p = feature["properties"]
        el = ET.SubElement(parent, f"{{{ns}}}{tag}", {"lat": f"{lat:.7f}", "lon": f"{lon:.7f}"})
        # Labels come from devices. ElementTree escapes markup, but XML has no
        # way to carry control characters at all.
        name = "".join(ch for ch in str(p["label"]) if ch.isprintable())
        ET.SubElement(el, f"{{{ns}}}name").text = f"{p['stop']} {name}"
        ET.SubElement(el, f"{{{ns}}}desc").text = (
            f"Look within {p['search_radius_m']} m. At least {p['plants_at_least']} plant(s), "
            f"seen in {p['photos']} photo(s)." + (" SIMULATED." if p["synthetic"] else ""))

    for f in listing["features"]:
        point(gpx, "wpt", f)
    if listing["features"]:
        rte = ET.SubElement(gpx, f"{{{ns}}}rte")
        ET.SubElement(rte, f"{{{ns}}}name").text = "Weeds to check"
        for f in listing["features"]:
            point(rte, "rtept", f)
    return ET.tostring(gpx, encoding="utf-8", xml_declaration=True)
