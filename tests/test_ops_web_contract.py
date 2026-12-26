"""The website reads the station's answers by name. This keeps both sides on the same names.

The website's tests check the same recorded answers (apps/web/tests/station-answers.test.ts), so a field
renamed here fails there, and a stale recording fails here. After a deliberate change to an answer:

    python tests/test_ops_web_contract.py      # record the answers again, then run the website's tests
"""

import json
import tempfile
import threading
import urllib.request
from datetime import date, datetime, timedelta, timezone
from http.server import ThreadingHTTPServer
from pathlib import Path

from agri_edge.agronomy.weather import Day, WeatherSeries
from agri_edge.ops import agronomy_service
from agri_edge.ops.api import OpsHandler, create_app_store
from agri_edge.ops.ingest import ingest

RECORDED = Path(__file__).resolve().parents[1] / "apps" / "web" / "tests" / "fixtures" / "station-answers.json"
FIELD = {"type": "Polygon", "coordinates": [[[-106.0, 52.0], [-105.997, 52.0], [-105.997, 52.002],
                                             [-106.0, 52.002], [-106.0, 52.0]]]}
SEEDED = ["overview", "live", "weather", "weather/derived", "sensors", "alerts", "map/geojson"]


def _mild_weather(lat, lon):
    """No network, and the same advice whatever the day."""
    ws = WeatherSeries(lat, lon, 500.0)
    ws.days = [Day(date=date.today() + timedelta(days=n), t_max=22.0, t_min=10.0,
                   source="model" if n < 0 else "forecast").with_et0(lat, 500.0) for n in range(-30, 7)]
    return ws


def _fly(store, when, weeds):
    ring = [[-106.0, 52.0], [-105.997, 52.0], [-105.997, 52.002], [-106.0, 52.002]]
    ingest(store, "agriedge/farm/f1/vehicle/scout1/detections", {
        "ts": when.isoformat(), "field_id": "north", "model": {"name": "m", "version": "1"},
        "frame": {"sequence": 0, "alt_rel_m": 17.0, "searched": True, "footprint": ring},
        "detections": {"type": "FeatureCollection", "features": [
            {"type": "Feature", "id": f"{when.timestamp()}-{i}",
             "geometry": {"type": "Point", "coordinates": [lon, 52.001]},
             "properties": {"label": "kochia", "confidence": 0.9, "position_error_m": 1.0}}
            for i, lon in enumerate(weeds)]}})


def answers(tmp: str) -> dict:
    """What a station says to each question the website asks."""
    out = {}
    real_weather, agronomy_service.weather_provider = agronomy_service.weather_provider, _mild_weather
    agronomy_service.clear_weather_cache()
    httpd = ThreadingHTTPServer(("127.0.0.1", 0), OpsHandler)
    threading.Thread(target=httpd.serve_forever, daemon=True).start()

    def ask(path, body=None):
        req = urllib.request.Request(f"http://127.0.0.1:{httpd.server_address[1]}/api/ops/{path}",
                                     data=None if body is None else json.dumps(body).encode(),
                                     headers={"Content-Type": "application/json"})
        with urllib.request.urlopen(req, timeout=10) as r:
            return json.loads(r.read())

    try:
        create_app_store(seed=True, sqlite_path=None)
        out.update({path: ask(path) for path in SEEDED})

        # The demo seed has no weeds, fields or prescriptions, so these come from a small station of its own.
        store = create_app_store(seed=False, sqlite_path=str(Path(tmp) / "ops.sqlite"))
        agronomy_service.upsert_field(store, {
            "field_id": "north", "name": "North", "crop": "canola", "seeded": "2026-05-15", "soil": "loam",
            "lat": 52.001, "lon": -105.9985, "boundary": FIELD})
        now = datetime.now(timezone.utc)
        _fly(store, now - timedelta(days=5), [-105.9985, -105.9980])
        _fly(store, now - timedelta(days=1), [-105.9985])
        for path in ("fields", "map/detections", "recommendations", "satellite?field=north"):
            out[path] = ask(path)
        rx = ask("prescriptions", {"field_id": "north", "source": "detections", "rate": 80, "cell_m": 60})
        out["prescriptions"] = ask("prescriptions")
        out["prescriptions/one"] = ask(f"prescriptions/{rx['prescription_id']}")
        out["prescriptions/one/approve"] = ask(f"prescriptions/{rx['prescription_id']}/approve",
                                               {"actor": "test", "wind_ms": 2.0})
        sprayed = (now - timedelta(days=3)).strftime("%Y-%m-%dT%H:%M:%SZ")
        out["patches/compare?field=north"] = ask(f"patches/compare?field=north&sprayed={sprayed}")
    finally:
        httpd.shutdown()
        httpd.server_close()
        agronomy_service.weather_provider = real_weather
        agronomy_service.clear_weather_cache()
    return out


def _shape(x):
    """Names and kinds, without the values. Lists take the shape of their first item."""
    if isinstance(x, dict):
        return {k: _shape(v) for k, v in x.items()}
    if isinstance(x, list):
        return [_shape(x[0])] if x else []
    if isinstance(x, bool) or x is None or isinstance(x, str):
        return type(x).__name__
    return "number"


def test_the_recorded_answers_are_what_the_station_says_today(tmp_path):
    recorded = json.loads(RECORDED.read_text(encoding="utf-8"))
    today = answers(str(tmp_path))
    assert today.keys() == recorded.keys()
    for path, answer in today.items():
        assert _shape(answer) == _shape(recorded[path]), f"{path} changed: see the top of this file"


if __name__ == "__main__":
    with tempfile.TemporaryDirectory(ignore_cleanup_errors=True) as tmp:
        text = json.dumps(answers(tmp), indent=1, ensure_ascii=False)
    RECORDED.write_text(text + "\n", encoding="utf-8", newline="\n")
    print(f"wrote {RECORDED} ({len(text) // 1024} kB)")
