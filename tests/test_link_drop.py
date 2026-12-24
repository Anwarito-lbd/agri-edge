"""When the radio link drops, the aircraft keeps photographing and the station
still ends up with every weed.

Two faults, both seen on the real path (HTTP publisher -> ops API):

* sending ran inside the capture loop, so with no link every photo waited out
  the whole network timeout -- 3 s against a 1 s photo interval, i.e. holes in
  the coverage;
* a frame that failed to send was dropped, and nothing could send it later: the
  spool's uploader speaks to a different server (POST /frames, multipart) and
  the ops station has no such route.
"""

from __future__ import annotations

import json
import socket
import threading
import time
import urllib.error
from http.server import ThreadingHTTPServer

import numpy as np
import pytest

from agri_edge.cli import main
from agri_edge.config import PublishConfig
from agri_edge.iot.edge_publisher import (
    BackgroundTransport,
    EdgePublisher,
    HttpTransport,
    build_publisher,
    push_spool_to_station,
)
from agri_edge.ops.api import OpsHandler, create_app_store
from agri_edge.store.spool import Priority, Spool

T0 = 1_790_000_000.0


def _meta(seq: int, n: int = 1) -> dict:
    return {"sequence": seq, "captured_at": T0 + seq, "field_id": "north",
            "telemetry": {"lat": 50.0, "lon": -104.0, "alt_rel_m": 45.0},
            "qa": {"severity": "ok", "checks": []},
            "detections": [{"label": "kochia", "confidence": 0.8, "lat": 50.0 + seq * 1e-4,
                            "lon": -104.0 + i * 1e-4, "position_error_m": 2.4} for i in range(n)]}


@pytest.fixture
def station(tmp_path):
    store = create_app_store(seed=False, sqlite_path=str(tmp_path / "ops.sqlite"))
    httpd = ThreadingHTTPServer(("127.0.0.1", 0), OpsHandler)
    threading.Thread(target=httpd.serve_forever, daemon=True).start()
    yield store, f"http://127.0.0.1:{httpd.server_address[1]}"
    httpd.shutdown()
    httpd.server_close()


@pytest.fixture
def silent_host():
    """Accepts the connection and never answers: what a half-dead link looks like."""
    s = socket.socket()
    s.bind(("127.0.0.1", 0))
    s.listen(16)
    yield f"http://127.0.0.1:{s.getsockname()[1]}"
    s.close()


class _Link:
    """A transport whose link can be cut."""

    def __init__(self, up: bool = True):
        self.up, self.got = up, []

    def send(self, topic, payload):
        if not self.up:
            raise OSError("no route to host")
        self.got.append(payload)

    def close(self):
        pass


def _wait(cond, timeout_s: float = 5.0) -> bool:
    end = time.monotonic() + timeout_s
    while time.monotonic() < end:
        if cond():
            return True
        time.sleep(0.01)
    return cond()


def _spool(tmp_path, metas) -> Spool:
    spool = Spool(tmp_path / "spool")
    for m in metas:
        spool.add(np.zeros((2, 2, 3), np.uint8), m, Priority.ANOMALY, "s", "north", m["sequence"])
    return spool


# -- in flight -----------------------------------------------------------------


def test_a_dead_link_does_not_hold_up_the_next_photo(silent_host):
    pub = build_publisher(PublishConfig(enabled=True, transport="http", endpoint=silent_host,
                                        timeout_s=1.0))
    t0 = time.monotonic()
    for seq in range(5):
        pub.publish_frame(_meta(seq))
    waited = time.monotonic() - t0
    pub.close()
    assert waited < 0.25, f"the capture loop waited {waited:.1f} s for the network"


def test_frames_queued_while_out_of_range_arrive_when_the_link_returns():
    link = _Link(up=False)
    bg = BackgroundTransport(link, retry_s=0.02)
    pub = EdgePublisher(bg, "f1", "scout1")
    for seq in range(4):
        pub.publish_frame(_meta(seq))
    time.sleep(0.1)
    assert link.got == []
    link.up = True
    assert _wait(lambda: len(link.got) == 4)
    assert [p["frame"]["sequence"] for p in link.got] == [0, 1, 2, 3]
    pub.close()


def test_the_queue_is_bounded_and_overflow_is_counted():
    bg = BackgroundTransport(_Link(up=False), max_queued=3, retry_s=0.02)
    pub = EdgePublisher(bg, "f1", "scout1")
    for seq in range(10):
        pub.publish_frame(_meta(seq))
    assert pub.stats.errors >= 6
    pub.close()


def test_a_refused_message_does_not_block_the_ones_behind_it():
    class Refusing(_Link):
        def send(self, topic, payload):
            if payload["frame"]["sequence"] == 0:
                raise urllib.error.HTTPError("u", 400, "bad", {}, None)
            super().send(topic, payload)

    link = Refusing()
    bg = BackgroundTransport(link, retry_s=0.02)
    pub = EdgePublisher(bg, "f1", "scout1")
    for seq in range(3):
        pub.publish_frame(_meta(seq))
    assert _wait(lambda: len(link.got) == 2)
    pub.close()


def test_closing_with_no_link_returns_promptly_and_says_what_is_left():
    bg = BackgroundTransport(_Link(up=False), retry_s=0.02, close_grace_s=0.1)
    pub = EdgePublisher(bg, "f1", "scout1")
    for seq in range(3):
        pub.publish_frame(_meta(seq))
    t0 = time.monotonic()
    pub.close()
    assert time.monotonic() - t0 < 2.0
    assert bg.undelivered == 3


# -- after landing ---------------------------------------------------------------


def test_the_spool_fills_in_what_the_link_missed_without_duplicates(tmp_path, station):
    store, url = station
    metas = [_meta(s, n=2) for s in range(5)]
    spool = _spool(tmp_path, metas)
    pub = EdgePublisher(HttpTransport(url), "f1", "scout1")
    for m in metas[:2]:                     # the live link carried two, then dropped
        assert pub.publish_frame(m)
    assert len(store.detections) == 4

    res = push_spool_to_station(spool, pub)
    assert res.all_ok and res.succeeded == 5
    assert len(store.detections) == 10, "every weed once, whichever way it arrived"
    assert push_spool_to_station(spool, pub).attempted == 0, "nothing left to send"


def test_sending_to_the_station_does_not_make_photos_deletable(tmp_path, station):
    """`uploaded` lets the quota delete the image. The station got a message,
    not the photo, so the photo must stay and must still be exported."""
    _, url = station
    spool = _spool(tmp_path, [_meta(0)])
    push_spool_to_station(spool, EdgePublisher(HttpTransport(url), "f1", "scout1"))
    assert len(spool.pending()) == 1
    assert spool.purge_uploaded() == 0


def test_an_unreachable_station_leaves_everything_for_next_time(tmp_path):
    spool = _spool(tmp_path, [_meta(s) for s in range(6)])
    res = push_spool_to_station(spool, EdgePublisher(_Link(up=False), "f1", "scout1"))
    assert res.failed == 3, "gives up after three in a row"
    link = _Link()
    assert push_spool_to_station(spool, EdgePublisher(link, "f1", "scout1")).succeeded == 6


def test_cli_sends_the_spool_to_the_station(tmp_path, station, capsys):
    store, url = station
    _spool(tmp_path, [_meta(s) for s in range(3)])
    cfg = tmp_path / "c.yaml"
    cfg.write_text(json.dumps({"spool": {"spool_dir": str(tmp_path / "spool")},
                               "publish": {"endpoint": url, "farm_id": "f1"}}), encoding="utf-8")
    assert main(["-c", str(cfg), "spool", "--upload", "--upload-to", "station"]) == 0
    assert len(store.detections) == 3


def test_the_station_is_told_whether_the_photo_passed_qa(tmp_path):
    """`qa` carries `severity`; the publisher read `passed`, which is never there,
    so every frame arrived as null."""
    link = _Link()
    pub = EdgePublisher(link, "f1", "scout1")
    pub.publish_frame(_meta(0))
    pub.publish_frame({**_meta(1), "qa": {"severity": "fail", "checks": []}})
    assert [p["frame"]["qa_passed"] for p in link.got] == [True, False]
