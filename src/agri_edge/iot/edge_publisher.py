"""Live reports from the aircraft: what it found, and how it is.

WHY
---
Until this module the pipeline's output went only to the spool, so the ops
station never saw a detection unless someone uploaded a spool afterwards. Here
each processed frame becomes one small message on
`agriedge/farm/{farm}/vehicle/{vehicle}/detections`, and periodic health on
`.../health` (topic contract: `iot/mqtt_topics.py`).

WHAT IT MUST NEVER DO
---------------------
* Block or break capture. HTTP sending happens on its own thread
  (`BackgroundTransport`), every failure is counted and swallowed, and the spool
  is the durable record: `agri-edge spool --upload --upload-to station` sends
  whatever the live link missed (`push_spool_to_station`).
* Carry a command. The vehicle topic subtree is report-only by construction
  (`VEHICLE_KINDS`), matching the read-only MAVLink contract.

DEPENDENCIES
------------
The HTTP transport is standard library. MQTT needs `paho-mqtt` (the `mqtt`
extra), imported only when that transport is chosen, so the Pi runtime still
installs with numpy + PyYAML alone.
"""

from __future__ import annotations

import json
import logging
import os
import threading
import time
import urllib.error
import urllib.request
from collections import deque
from dataclasses import dataclass
from typing import TYPE_CHECKING, Any, Protocol

from .mqtt_topics import vehicle_topic

if TYPE_CHECKING:
    from ..store.spool import Spool
    from ..store.uploader import UploadResult

log = logging.getLogger(__name__)

SCHEMA_VERSION = 1


def detections_message(metadata: dict, vehicle_id: str) -> dict:
    """One frame's sidecar -> the `detections` payload.

    Only georeferenced detections become GeoJSON features: a detection without a
    position cannot be put on a map, and inventing one is exactly what the
    georeference refuses to do. The unplaced count is still reported so the
    dashboard can say "12 found, 3 could not be located".
    """
    telem = metadata.get("telemetry") or {}
    model = metadata.get("model") or {}
    dets = metadata.get("detections") or []
    severity = (metadata.get("qa") or {}).get("severity")
    features = []
    unplaced = 0
    for i, d in enumerate(dets):
        if d.get("lat") is None or d.get("lon") is None:
            unplaced += 1
            continue
        props = {k: d.get(k) for k in ("label", "confidence", "source_label",
                                       "position_error_m", "in_treatment_zone",
                                       "validated_locally", "may_drive_treatment")
                 if d.get(k) is not None}
        features.append({
            "type": "Feature",
            "id": f"{metadata.get('sequence', 0)}-{i}",
            "geometry": {"type": "Point", "coordinates": [d["lon"], d["lat"]]},
            "properties": props,
        })
    captured = metadata.get("captured_at")
    return {
        "schema_version": SCHEMA_VERSION,
        "ts": _iso(captured) if isinstance(captured, (int, float)) else None,
        "device_id": vehicle_id,
        "site": metadata.get("site"),
        "field_id": metadata.get("field_id"),
        "frame": {
            "sequence": metadata.get("sequence"),
            "lat": telem.get("lat"),
            "lon": telem.get("lon"),
            "alt_rel_m": telem.get("alt_rel_m"),
            "qa_passed": None if severity is None else severity == "ok",
            "inference_error": metadata.get("inference_error"),
            # What the photo covered, so the station can tell "no weed here" from
            # "nobody looked here". Sent for every photo, weeds or not.
            "searched": bool(metadata.get("searched")),
            "footprint": ([[round(lon, 7), round(lat, 7)] for lat, lon in metadata["footprint"]]
                          if metadata.get("footprint") else None),
        },
        "model": {"name": model.get("name"), "version": model.get("version"),
                  "validated_locally": model.get("validated_locally")} if model else None,
        "unplaced": unplaced,
        "detections": {"type": "FeatureCollection", "features": features},
    }


def health_message(vehicle_id: str, stats: dict, telemetry: Any = None,
                   spool_stats: dict | None = None) -> dict:
    t = telemetry
    return {
        "schema_version": SCHEMA_VERSION,
        "ts": _iso(time.time()),
        "device_id": vehicle_id,
        "battery_pct": getattr(t, "battery_pct", None),
        "fix": getattr(t, "fix_name", None),
        "satellites": getattr(t, "satellites", None),
        "stats": dict(stats),
        "spool": dict(spool_stats or {}),
    }


def _iso(epoch: float) -> str:
    from datetime import datetime, timezone

    return datetime.fromtimestamp(float(epoch), tz=timezone.utc).isoformat()


class Transport(Protocol):
    def send(self, topic: str, payload: dict) -> None: ...
    def close(self) -> None: ...


class HttpTransport:
    """POST {topic, payload} to the ops API's /api/ops/ingest."""

    def __init__(self, endpoint: str, token: str | None = None, timeout_s: float = 3.0):
        self.url = endpoint.rstrip("/") + "/api/ops/ingest"
        self.token = token
        self.timeout_s = timeout_s

    def send(self, topic: str, payload: dict) -> None:
        body = json.dumps({"topic": topic, "payload": payload}).encode("utf-8")
        req = urllib.request.Request(self.url, data=body, method="POST",
                                     headers={"Content-Type": "application/json",
                                              "User-Agent": "agri-edge/0.1"})
        if self.token:
            req.add_header("Authorization", f"Bearer {self.token}")
        with urllib.request.urlopen(req, timeout=self.timeout_s) as resp:
            resp.read()

    def close(self) -> None:
        pass


class BackgroundTransport:
    """Hands messages to a sender thread, so a dead link never holds up a photo.

    Sending over HTTP blocks for the whole timeout when the station is out of
    range. In the capture loop that was 3 s per photo against a 1 s interval --
    gaps in the coverage. Here `send` only queues; the thread delivers in order
    and retries until the link returns. MQTT does not need this: paho queues and
    reconnects by itself.

    The queue is memory, and bounded. What does not fit, or is still waiting at
    `close`, is counted in `undelivered` and remains in the spool.
    """

    def __init__(self, inner: Transport, max_queued: int = 500, retry_s: float = 2.0,
                 close_grace_s: float = 3.0):
        self.inner = inner
        self.max_queued = max_queued
        self.retry_s = retry_s
        self.close_grace_s = close_grace_s
        self._queue: deque[tuple[str, dict]] = deque()
        self._lost = 0
        self._wake = threading.Condition()
        self._stop = False
        self._thread = threading.Thread(target=self._run, name="edge-publisher", daemon=True)
        self._thread.start()

    @property
    def undelivered(self) -> int:
        return self._lost + len(self._queue)

    def send(self, topic: str, payload: dict) -> None:
        with self._wake:
            if len(self._queue) >= self.max_queued:
                self._lost += 1
                raise RuntimeError("send queue is full; the frame stays in the spool")
            self._queue.append((topic, payload))
            self._wake.notify_all()

    def _run(self) -> None:
        while True:
            with self._wake:
                self._wake.wait_for(lambda: self._stop or bool(self._queue))
                if self._stop:
                    return
                topic, payload = self._queue[0]     # removed only once it is delivered
            try:
                self.inner.send(topic, payload)
            except Exception as exc:  # noqa: BLE001 - any failure is "not now" or "never"
                refused = (isinstance(exc, urllib.error.HTTPError)
                           and 400 <= exc.code < 500 and exc.code not in (408, 429))
                with self._wake:
                    if refused:
                        # The station answered and said no. Sending the same
                        # message again would block everything behind it.
                        log.warning("station refused a report (%s)", exc)
                        self._queue.popleft()
                        self._lost += 1
                    else:
                        self._wake.wait_for(lambda: self._stop, timeout=self.retry_s)
                continue
            with self._wake:
                self._queue.popleft()
                self._wake.notify_all()

    def close(self) -> None:
        with self._wake:
            self._wake.wait_for(lambda: not self._queue, timeout=self.close_grace_s)
            self._stop = True
            self._wake.notify_all()
        if self.undelivered:
            log.warning("%d report(s) did not reach the station. They are in the spool: "
                        "run `agri-edge spool --upload --upload-to station` when it is in reach.",
                        self.undelivered)
        self.inner.close()


class MqttTransport:  # pragma: no cover - needs a broker; exercised in the ground_iot stack
    """Publish with paho-mqtt, QoS 1, reconnecting in paho's own loop thread."""

    def __init__(self, host: str, port: int = 1883, username: str | None = None,
                 password: str | None = None, tls: bool = False, client_id: str = ""):
        try:
            import paho.mqtt.client as mqtt
        except ImportError as exc:
            raise RuntimeError("MQTT publishing needs paho-mqtt: pip install 'agri-edge[mqtt]'") from exc
        self._client = mqtt.Client(mqtt.CallbackAPIVersion.VERSION2, client_id=client_id)
        if username:
            self._client.username_pw_set(username, password)
        if tls:
            self._client.tls_set()
        self._client.reconnect_delay_set(min_delay=1, max_delay=60)
        self._client.connect_async(host, port, keepalive=30)
        self._client.loop_start()

    def send(self, topic: str, payload: dict) -> None:
        info = self._client.publish(topic, json.dumps(payload), qos=1)
        if info.rc != 0:
            raise RuntimeError(f"publish failed rc={info.rc}")

    def close(self) -> None:
        self._client.loop_stop()
        self._client.disconnect()


@dataclass
class PublishStats:
    # Accepted by the transport. Behind BackgroundTransport or MQTT that means
    # queued, not yet delivered.
    sent: int = 0
    errors: int = 0
    last_error: str | None = None

    def as_dict(self) -> dict:
        return {"sent": self.sent, "errors": self.errors, "last_error": self.last_error}


class EdgePublisher:
    """Best-effort reporter. `publish_*` never raises."""

    def __init__(self, transport: Transport, farm_id: str, vehicle_id: str):
        self.transport = transport
        self.farm_id = farm_id
        self.vehicle_id = vehicle_id
        self.stats = PublishStats()
        self._det_topic = vehicle_topic(farm_id, vehicle_id, "detections")
        self._health_topic = vehicle_topic(farm_id, vehicle_id, "health")

    def publish_frame(self, metadata: dict) -> bool:
        return self._send(self._det_topic, lambda: detections_message(metadata, self.vehicle_id))

    def publish_health(self, stats: dict, telemetry: Any = None, spool_stats: dict | None = None) -> bool:
        return self._send(self._health_topic,
                          lambda: health_message(self.vehicle_id, stats, telemetry, spool_stats))

    def _send(self, topic: str, build) -> bool:
        try:
            self.transport.send(topic, build())
        except Exception as exc:  # noqa: BLE001 - the link is optional; capture is not
            self.stats.errors += 1
            self.stats.last_error = f"{type(exc).__name__}: {exc}"
            log.debug("publish to %s failed: %s", topic, exc)
            return False
        self.stats.sent += 1
        return True

    def close(self) -> None:
        try:
            self.transport.close()
        except Exception:  # noqa: BLE001
            pass


def push_spool_to_station(spool: Spool, publisher: EdgePublisher, limit: int | None = None,
                          stop_after_failures: int = 3) -> UploadResult:
    """Send the station every spooled frame it has not been sent from here.

    Frames the live link already delivered are sent again, harmlessly: the
    station keys each detection on vehicle, capture time and position in the
    frame, so a repeat replaces rather than duplicates.

    Progress is its own flag, not `uploaded`. That one lets the disk quota delete
    the photo, and the station receives a message, never the photo.
    """
    from ..store.uploader import UploadResult

    result = UploadResult()
    entries = [e for e in spool.entries(include_uploaded=True) if not e.station_sent]
    entries.sort(key=lambda e: (e.priority, e.created_at))
    consecutive = 0
    try:
        for entry in entries[:limit]:
            try:
                meta = json.loads((spool.dir / entry.meta_path).read_text(encoding="utf-8"))
            except (OSError, json.JSONDecodeError) as exc:
                result.errors.append(f"{entry.entry_id}: sidecar unreadable ({exc}); skipped")
                continue
            result.attempted += 1
            if publisher.publish_frame(meta):
                result.succeeded += 1
                result.uploaded_ids.append(entry.entry_id)
                consecutive = 0
                continue
            result.failed += 1
            result.errors.append(f"{entry.entry_id}: {publisher.stats.last_error}")
            consecutive += 1
            if consecutive >= stop_after_failures:
                log.warning("%d failures in a row; the station is probably out of reach.", consecutive)
                break
    finally:
        spool.mark_station_sent(result.uploaded_ids)
    return result


def station_transport(cfg) -> HttpTransport:
    """Direct HTTP to the station in a PublishConfig: blocking, errors raised."""
    return HttpTransport(cfg.endpoint, os.environ.get("OPS_API_TOKEN"), cfg.timeout_s)


def build_publisher(cfg) -> EdgePublisher | None:
    """From a PublishConfig. None when disabled. Credentials from the environment."""
    if not getattr(cfg, "enabled", False):
        return None
    if cfg.transport == "http":
        transport: Transport = BackgroundTransport(station_transport(cfg))
    elif cfg.transport == "mqtt":
        transport = MqttTransport(cfg.mqtt_host, cfg.mqtt_port,
                                  os.environ.get("MQTT_USERNAME"),
                                  os.environ.get("MQTT_PASSWORD"),
                                  tls=cfg.mqtt_tls, client_id=f"agri-edge-{cfg.vehicle_id}")
    else:
        raise ValueError(f"publish.transport must be http or mqtt, got {cfg.transport!r}")
    return EdgePublisher(transport, cfg.farm_id, cfg.vehicle_id)
