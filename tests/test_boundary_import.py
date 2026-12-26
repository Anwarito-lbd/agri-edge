"""A field boundary from a file: KML, zipped shapefile, GeoJSON.

Every refusal carries a stable `code`, because the web app translates it.
"""

from __future__ import annotations

import base64
import http.client
import io
import json
import struct
import threading
import time
import urllib.error
import urllib.request
import zipfile
from http.server import ThreadingHTTPServer

import numpy as np
import pytest

from agri_edge.ops import auth
from agri_edge.ops import boundary_import as bi
from agri_edge.ops.api import OpsHandler, create_app_store
from agri_edge.prescription import shapefile

from test_crs import snyder_tm, tm_prj

# About 400 m x 400 m near Regina: 16 ha.
W, S, E, N = -104.6000, 50.4500, -104.59435, 50.4536
RING = [[W, S], [E, S], [E, N], [W, N], [W, S]]
HOLE = [[-104.598, 50.451], [-104.598, 50.452], [-104.597, 50.452], [-104.597, 50.451], [-104.598, 50.451]]
AREA_HA = 16.0
NAME_FIELD = [("FIELD_NAME", "C", 40, 0)]


def poly(*rings):
    return {"type": "Polygon", "coordinates": [list(r) for r in rings]}


def geojson(obj) -> bytes:
    return json.dumps(obj).encode()


def shift(ring, dlon):
    return [[x + dlon, y] for x, y in ring]


def kml(body: str, head: str = '<?xml version="1.0" encoding="UTF-8"?>') -> bytes:
    return f'{head}<kml xmlns="http://www.opengis.net/kml/2.2"><Document>{body}</Document></kml>'.encode()


def placemark(ring, name="North quarter", holes=()):
    def lr(r):
        return "<LinearRing><coordinates>\n" + "\n ".join(f"{x},{y},0" for x, y in r) + "\n</coordinates></LinearRing>"
    inner = "".join(f"<innerBoundaryIs>{lr(h)}</innerBoundaryIs>" for h in holes)
    return (f"<Placemark><name>{name}</name><Polygon><outerBoundaryIs>{lr(ring)}</outerBoundaryIs>{inner}"
            "</Polygon></Placemark>")


def zipped(files: dict[str, bytes], compression=zipfile.ZIP_DEFLATED) -> bytes:
    buf = io.BytesIO()
    with zipfile.ZipFile(buf, "w", compression) as z:
        for name, data in files.items():
            z.writestr(name, data)
    return buf.getvalue()


def shp_files(rings, names, prj: str | None = shapefile.WGS84_PRJ, stem="fields"):
    parts = shapefile.write([[tuple(p) for p in r] for r in rings], [{"FIELD_NAME": n} for n in names], NAME_FIELD)
    files = {stem + ext: data for ext, data in parts.items() if ext != ".prj"}
    if prj is not None:
        files[stem + ".prj"] = prj.encode()
    return files


def multi_ring_shp(rings, shape_type=5) -> bytes:
    """One polygon record with several parts; the repo's writer only does single rings."""
    pts = [p for r in rings for p in r]
    starts = np.cumsum([0] + [len(r) for r in rings[:-1]])
    body = struct.pack("<i4d2i", shape_type, 0, 0, 0, 0, len(rings), len(pts))
    body += b"".join(struct.pack("<i", int(s)) for s in starts)
    body += b"".join(struct.pack("<2d", *p) for p in pts)
    if shape_type == 15:
        body += struct.pack("<2d", 0, 0) + b"".join(struct.pack("<d", 577.0) for _ in pts)
    rec = struct.pack(">2i", 1, len(body) // 2) + body
    head = struct.pack(">7i", 9994, 0, 0, 0, 0, 0, (100 + len(rec)) // 2) + struct.pack("<2i8d", 1000, shape_type, *[0] * 8)
    return head + rec


def one(result):
    assert len(result["boundaries"]) == 1, result
    return result["boundaries"][0]


def refused(name, data) -> str:
    with pytest.raises(bi.BoundaryError) as exc:
        bi.parse_boundary_file(name, data)
    assert exc.value.code in bi.ERROR_CODES
    assert str(exc.value)
    return exc.value.code


def assert_is_the_field(b, name="North quarter", holes=0):
    assert b["name"] == name
    assert b["area_ha"] == pytest.approx(AREA_HA, rel=0.01)
    assert b["boundary"]["type"] == "Polygon"
    ring = b["boundary"]["coordinates"][0]
    assert ring[0] == ring[-1] and len(ring) == 5
    assert min(p[0] for p in ring) == pytest.approx(W, abs=3e-7)
    assert max(p[1] for p in ring) == pytest.approx(N, abs=3e-7)
    assert (b["lat"], b["lon"]) == (pytest.approx((S + N) / 2, abs=1e-6), pytest.approx((W + E) / 2, abs=1e-6))
    assert len(b["boundary"]["coordinates"]) == 1 + holes


# -- GeoJSON -------------------------------------------------------------------------


@pytest.mark.parametrize("obj,name", [
    (poly(RING), None),
    ({"type": "Feature", "properties": {"name": "North quarter"}, "geometry": poly(RING)}, "North quarter"),
    ({"type": "FeatureCollection", "features": [
        {"type": "Feature", "properties": None, "geometry": {"type": "Point", "coordinates": [W, S]}},
        {"type": "Feature", "properties": {"Field_Name": "North quarter"}, "geometry": poly(RING)}]}, "North quarter"),
])
def test_geojson(obj, name):
    out = bi.parse_boundary_file("farm.geojson", geojson(obj))
    assert out["format"] == "geojson"
    assert_is_the_field(one(out), name)


def test_geojson_with_a_byte_order_mark_and_the_json_extension():
    assert_is_the_field(one(bi.parse_boundary_file("FARM.JSON", b"\xef\xbb\xbf" + geojson(poly(RING)))), None)


def test_a_hole_is_kept_and_taken_off_the_area():
    b = one(bi.parse_boundary_file("f.geojson", geojson(poly(RING, HOLE))))
    assert len(b["boundary"]["coordinates"]) == 2
    assert b["area_ha"] == pytest.approx(AREA_HA - 0.788, abs=0.05)


def test_a_multipolygon_becomes_one_choice_per_part():
    mp = {"type": "MultiPolygon", "coordinates": [[RING], [shift(RING, 0.01)]]}
    out = bi.parse_boundary_file("f.geojson", geojson({"type": "Feature", "properties": {"name": "Home"}, "geometry": mp}))
    assert [b["name"] for b in out["boundaries"]] == ["Home (1/2)", "Home (2/2)"]


def test_cleaning_a_clean_outline_changes_nothing():
    assert bi.validate_polygon(poly(RING, HOLE)) == poly(RING, HOLE)


def test_an_unclosed_ring_is_closed_and_repeated_points_dropped():
    b = one(bi.parse_boundary_file("f.geojson", geojson(poly([RING[0], RING[0], *RING[1:4]]))))
    assert len(b["boundary"]["coordinates"][0]) == 5


def test_a_projected_geojson_is_refused_rather_than_misplaced():
    crs = {"type": "name", "properties": {"name": "urn:ogc:def:crs:EPSG::26913"}}
    assert refused("f.geojson", geojson({**poly(RING), "crs": crs})) == "unsupported_crs"
    ok = {"type": "name", "properties": {"name": "urn:ogc:def:crs:OGC:1.3:CRS84"}}
    assert one(bi.parse_boundary_file("f.geojson", geojson({**poly(RING), "crs": ok})))


# -- KML -----------------------------------------------------------------------------


def test_kml():
    out = bi.parse_boundary_file("farm.kml", kml("<Folder>" + placemark(RING, holes=[HOLE]) + "</Folder>"))
    assert out["format"] == "kml"
    b = one(out)
    assert b["name"] == "North quarter" and len(b["boundary"]["coordinates"]) == 2


def test_kml_with_several_fields_keeps_their_names_including_accents():
    out = bi.parse_boundary_file("f.kml", kml(placemark(RING, "Érablière") + placemark(shift(RING, 0.01), "B")))
    assert [b["name"] for b in out["boundaries"]] == ["Érablière", "B"]


def test_kml_multigeometry_and_no_namespace():
    inner = placemark(RING).replace("<Polygon>", "<MultiGeometry><Polygon>").replace("</Polygon>", "</Polygon></MultiGeometry>")
    assert_is_the_field(one(bi.parse_boundary_file("f.kml", f"<kml>{inner}</kml>".encode())))


BOMB = ('<?xml version="1.0"?><!DOCTYPE lolz [<!ENTITY a "lol">'
        + "".join(f'<!ENTITY {chr(98 + i)} "{("&" + chr(97 + i) + ";") * 10}">' for i in range(9)) + "]>")


@pytest.mark.parametrize("head", [
    BOMB,
    '<?xml version="1.0"?><!DOCTYPE kml [<!ENTITY x SYSTEM "file:///etc/passwd">]>',
    '<?xml version="1.0"?><!DOCTYPE kml SYSTEM "http://attacker.invalid/x.dtd">',
], ids=["billion laughs", "external entity", "external dtd"])
def test_kml_entities_are_never_expanded(head):
    t0 = time.perf_counter()
    assert refused("f.kml", kml(placemark(RING, "&j;"), head)) == "xml_entities"
    assert time.perf_counter() - t0 < 1


@pytest.mark.parametrize("data", [
    b"", b"\x00\x01", b"<kml><Placemark>",
    kml(placemark(RING).replace(f"{W},{S},0", "abc,def")),
    kml(placemark(RING).replace(f"{W},{S},0", "nan,nan")),
])
def test_broken_kml(data):
    assert refused("f.kml", data) == "bad_file"


def test_a_very_deep_kml_does_not_crash_the_server():
    assert refused("f.kml", b"<a>" * 200_000 + b"</a>" * 200_000) == "no_polygon"


# -- shapefile -----------------------------------------------------------------------


def test_zipped_shapefile_in_wgs84():
    out = bi.parse_boundary_file("farm.zip", zipped(shp_files([RING], ["North quarter"])))
    assert out["format"] == "shapefile" and out["warnings"] == []
    assert_is_the_field(one(out))


@pytest.mark.parametrize("prj,lon0,k0,fe", [
    (tm_prj("NAD_1983_UTM_Zone_13N", -105.0), -105.0, 0.9996, 500000.0),
    (tm_prj("NAD_1983_10TM", -115.0, 0.9992, 500000.0), -115.0, 0.9992, 500000.0),
])
def test_a_projected_shapefile_is_reprojected_to_wgs84(prj, lon0, k0, fe):
    ring = [list(snyder_tm(y, x, lon0, k0, fe)) for x, y in RING]
    out = bi.parse_boundary_file("farm.zip", zipped(shp_files([ring], ["North quarter"], prj)))
    assert out["crs"].startswith("NAD_1983")
    if lon0 == -105.0:                        # Snyder's series is only cm-accurate near its meridian
        assert_is_the_field(one(out))
    assert one(out)["lat"] == pytest.approx((S + N) / 2, abs=1e-5)


def test_folders_upper_case_and_mac_resource_forks_are_normal():
    files = {f"Export/{k.upper()}": v for k, v in shp_files([RING], ["North quarter"]).items()}
    files["__MACOSX/Export/._FIELDS.SHP"] = b"\x00\x05\x16\x07junk"
    assert_is_the_field(one(bi.parse_boundary_file("farm.zip", zipped(files))))


def test_the_name_column_is_read_in_the_encoding_the_cpg_names():
    files = shp_files([RING], ["Érablière"])
    assert one(bi.parse_boundary_file("f.zip", zipped(files)))["name"] == "Érablière"
    files["fields.dbf"] = files["fields.dbf"].replace("Érablière".encode(), "Érablière".encode("cp1252") + b"  ")
    del files["fields.cpg"]
    assert one(bi.parse_boundary_file("f.zip", zipped(files)))["name"] == "Érablière"


@pytest.mark.parametrize("shape_type", [5, 15])
def test_parts_are_sorted_into_outlines_and_holes_whatever_their_winding(shape_type):
    for hole in (HOLE, HOLE[::-1]):
        files = {"f.shp": multi_ring_shp([hole, RING, shift(RING, 0.01)], shape_type),
                 "f.prj": shapefile.WGS84_PRJ.encode()}
        out = bi.parse_boundary_file("f.zip", zipped(files))
        assert sorted(len(b["boundary"]["coordinates"]) for b in out["boundaries"]) == [1, 2]


def test_no_prj_is_accepted_with_a_warning_only_when_the_numbers_are_degrees():
    out = bi.parse_boundary_file("f.zip", zipped(shp_files([RING], ["North quarter"], None)))
    assert out["warnings"] == ["no_prj"]
    assert_is_the_field(one(out))
    utm = [list(snyder_tm(y, x, -105.0)) for x, y in RING]
    assert refused("f.zip", zipped(shp_files([utm], ["x"], None))) == "missing_prj"


def test_an_unreadable_projection_is_refused():
    assert refused("f.zip", zipped(shp_files([RING], ["x"], tm_prj().replace("1983", "1927")))) == "unsupported_crs"


def test_a_point_shapefile_has_no_outline():
    shp = bytearray(shp_files([RING], ["x"])["fields.shp"])
    shp[32:36] = struct.pack("<i", 1)
    assert refused("f.zip", zipped({"f.shp": bytes(shp)})) == "no_polygon"


@pytest.mark.parametrize("cut", [10, 99, 105, 130, 180])
def test_a_truncated_shapefile(cut):
    files = shp_files([RING], ["x"])
    files["fields.shp"] = files["fields.shp"][:cut]
    assert refused("f.zip", zipped(files)) == "bad_file"


def test_counts_that_lie_about_the_data_are_refused_without_allocating():
    shp = bytearray(shp_files([RING], ["x"])["fields.shp"])
    for offset in (108 + 36, 108 + 40):       # NumParts, NumPoints of the first record
        bad = bytearray(shp)
        bad[offset:offset + 4] = struct.pack("<i", 2_000_000_000)
        assert refused("f.zip", zipped({"f.shp": bytes(bad)})) == "bad_file"


def test_a_damaged_dbf_costs_the_names_not_the_outline():
    files = shp_files([RING], ["x"])
    files["fields.dbf"] = b"\x03garbage"
    assert one(bi.parse_boundary_file("f.zip", zipped(files)))["name"] is None


# -- hostile zips --------------------------------------------------------------------


@pytest.mark.parametrize("name", ["../fields.shp", "a/../../fields.shp", "/etc/fields.shp", "C:\\x\\fields.shp", "..\\fields.shp"])
def test_path_traversal_in_a_zip(name):
    files = shp_files([RING], ["x"])
    files[name] = files.pop("fields.shp")
    # ZipInfo rewrites backslashes on Windows, so put the raw name in by hand.
    placeholder = "Q" * len(name)
    data = zipped({(placeholder if k == name else k): v for k, v in files.items()})
    assert refused("f.zip", data.replace(placeholder.encode(), name.encode())) == "unsafe_zip"


def test_a_zip_bomb_is_refused_from_its_directory():
    t0 = time.perf_counter()
    data = zipped({**shp_files([RING], ["x"]), "pad.sbn": b"\0" * (bi.MAX_UNZIPPED_BYTES + 1)})
    assert len(data) < bi.MAX_FILE_BYTES
    assert refused("f.zip", data) == "zip_too_big"
    assert time.perf_counter() - t0 < 5


def test_a_zip_that_lies_about_its_sizes_cannot_inflate_past_the_limit(monkeypatch):
    big = b"\0" * 3_000_000
    data = bytearray(zipped({"fields.shp": big}))
    # Claim 1000 bytes in both the local header and the central directory.
    real, fake = struct.pack("<I", len(big)), struct.pack("<I", 1000)
    data = bytes(data).replace(real, fake)
    assert refused("f.zip", data) == "bad_file"


def test_too_many_entries():
    data = zipped({f"f{i}.txt": b"" for i in range(bi.MAX_ZIP_ENTRIES + 1)})
    assert refused("f.zip", data) == "unsafe_zip"


def test_encrypted_and_exotic_compression_are_refused():
    data = bytearray(zipped(shp_files([RING], ["x"])))
    i = data.index(b"PK\x01\x02")
    while i != -1:                            # set the encryption bit on every directory entry
        data[i + 8] |= 1
        i = data.find(b"PK\x01\x02", i + 4)
    assert refused("f.zip", bytes(data)) == "unsafe_zip"
    assert refused("f.zip", zipped(shp_files([RING], ["x"]), zipfile.ZIP_LZMA)) == "unsafe_zip"


def test_a_zip_without_a_shapefile_and_a_file_that_is_no_zip():
    assert refused("f.zip", zipped({"readme.txt": b"hi", "inner.zip": zipped(shp_files([RING], ["x"]))})) == "no_shapefile"
    assert refused("f.zip", b"PK nope") == "bad_file"


# -- the file itself -----------------------------------------------------------------


@pytest.mark.parametrize("name", ["farm.shp", "farm.kmz", "farm", "farm.kml.exe", ""])
def test_other_file_types(name):
    assert refused(name, b"x") == "unsupported_type"


def test_too_large():
    assert refused("f.kml", b" " * (bi.MAX_FILE_BYTES + 1)) == "file_too_large"


@pytest.mark.parametrize("data", [
    b"", b"{", b"[1,2]", b"\xff\xfe\x00", b"[" * 100_000, b'{"type":"Polygon"}',
    b'{"type":"Polygon","coordinates":[[[NaN,1],[1,1],[1,2]]]}',
    b'{"type":"Polygon","coordinates":[["ab","cd","ef"]]}',
    b'{"type":"Polygon","coordinates":[[[1' + b"0" * 400 + b',1],[1,1],[1,2]]]}',
    b'{"type":"FeatureCollection","features":[1,2]}',
    b'{"type":"FeatureCollection","features":{}}',
    b'{"type":"Feature","geometry":[]}',
], ids=range(12))
def test_broken_geojson(data):
    assert refused("f.geojson", data) == "bad_file"


def test_geojson_without_an_area():
    line = {"type": "LineString", "coordinates": RING}
    assert refused("f.geojson", geojson(line)) == "no_polygon"
    assert refused("f.geojson", geojson({"type": "FeatureCollection", "features": []})) == "no_polygon"


# -- is it a field? ------------------------------------------------------------------


BOWTIE = [[W, S], [E, N], [E, S], [W, N], [W, S]]
PINCHED = [[W, S], [E, S], [(W + E) / 2, (S + N) / 2], [E, N], [W, N], [(W + E) / 2, (S + N) / 2], [W, S]]
SPIKE = [[W, S], [E, S], [E + 0.001, S], [E, S], [E, N], [W, N], [W, S]]


@pytest.mark.parametrize("rings,code", [
    ([BOWTIE], "self_intersection"),
    ([PINCHED], "self_intersection"),
    ([SPIKE], "self_intersection"),
    ([RING, shift(HOLE, 0.004)], "self_intersection"),        # the hole crosses the outline
    ([RING, shift(HOLE, 0.02)], "self_intersection"),         # the hole is outside it
    ([RING, HOLE, HOLE], "self_intersection"),                # a hole counted twice
    ([[RING[0], RING[1], RING[0], RING[1]]], "too_few_points"),
    ([[RING[0], RING[1]]], "too_few_points"),
    ([], "too_few_points"),
    ([[[y, x] for x, y in RING]], "out_of_range"),            # lat/lon swapped: latitude -104
    ([[[500000, 5588000], [500400, 5588000], [500400, 5588400], [500000, 5588000]]], "out_of_range"),
    ([[[W, S], [W + 1e-4, S], [W + 1e-4, S + 1e-4], [W, S]]], "area_too_small"),
    ([[[W, S], [W + 0.2, S], [W + 0.2, S + 0.1], [W, S]]], "area_too_large"),
    ([[[-120, 50], [-60, 50], [-60, 60], [-120, 50]]], "area_too_large"),
])
def test_geometry_that_is_not_a_field(rings, code):
    assert refused("f.geojson", geojson(poly(*rings))) == code
    with pytest.raises(bi.BoundaryError) as exc:              # the same gate guards a saved field
        bi.validate_polygon(poly(*rings))
    assert exc.value.code == code


def test_an_l_shaped_field_and_a_hole_touching_the_edge_are_fine():
    mx, my = (W + E) / 2, (S + N) / 2
    bi.validate_polygon(poly([[W, S], [E, S], [E, my], [mx, my], [mx, N], [W, N], [W, S]]))
    bi.validate_polygon(poly(RING, [[W, my], [mx, my + 0.0005], [mx, my - 0.0005], [W, my]]))


def test_one_bad_outline_does_not_block_the_rest_of_the_farm():
    feats = [{"type": "Feature", "properties": {"name": n}, "geometry": poly(r)}
             for n, r in (("Good", RING), ("Bad", BOWTIE))]
    out = bi.parse_boundary_file("f.geojson", geojson({"type": "FeatureCollection", "features": feats}))
    assert [b["name"] for b in out["boundaries"]] == ["Good"]
    assert out["skipped"] == [{"name": "Bad", "code": "self_intersection"}]


def circle(n, wobble=0.0):
    a = np.linspace(0, 2 * np.pi, n, endpoint=False)
    r = 0.005 * (1 + wobble * np.cos(a * n / 2))
    return [[W + float(x), S + float(y)] for x, y in zip(r * np.cos(a), r * np.sin(a) * 0.64)]


def test_limits_on_points_and_outlines():
    bi.validate_polygon(poly(circle(2000)))
    assert refused("f.geojson", geojson(poly(circle(bi.MAX_VERTICES + 1)))) == "too_complex"
    many = {"type": "MultiPolygon", "coordinates": [[RING]] * (bi.MAX_OUTLINES + 1)}
    assert refused("f.geojson", geojson(many)) == "too_complex"
    tiny = [shift(HOLE, 1e-9 * i) for i in range(bi.MAX_RINGS)]
    assert refused("f.geojson", geojson(poly(RING, *tiny))) == "too_complex"


def dense_square(n):
    t = np.linspace(0, 1, n // 4, endpoint=False)
    sides = [(t, 0 * t), (0 * t + 1, t), (1 - t, 0 * t + 1), (0 * t, 1 - t)]
    return [[W + (E - W) * float(x), S + (N - S) * float(y)] for xs, ys in sides for x, y in zip(xs, ys)]


def nested(n):
    return [[[W + 0.003 + s * x, S + 0.0018 + s * y] for x, y in ((-1, -1), (1, -1), (1, 1), (-1, 1), (-1, -1))]
            for s in np.linspace(0.0001, 0.0015, n)]


def slanted_zigzag(n):
    """Every segment overlaps every other one in x and in y, and none cross."""
    t = np.linspace(0, 0.0005, n)
    pts = [[round(W + float(d) + 0.004 * (i % 2), 7), round(S - float(d) + 0.004 * (i % 2), 7)] for i, d in enumerate(t)]
    return [*pts, [pts[-1][0] - 0.001, pts[-1][1] - 0.001], [W - 0.001, S - 0.001]]


@pytest.mark.parametrize("make,outcome", [
    # A whole farm at the size limits, surveyed densely: accepted.
    (lambda: geojson({"type": "MultiPolygon", "coordinates": [[dense_square(4_900)]] * 10}), 10),
    # Shapes built to make the checks quadratic: refused early.
    (lambda: geojson({"type": "MultiPolygon", "coordinates": [[slanted_zigzag(4_900)]] * 10}), "too_complex"),
    (lambda: geojson({"type": "MultiPolygon", "coordinates": [nested(bi.MAX_RINGS)] * 20}), "self_intersection"),
], ids=["dense farm", "slanted zigzag", "nested rings"])
def test_no_file_holds_the_station_past_the_web_proxys_8_second_timeout(make, outcome):
    data = make()
    t0 = time.perf_counter()
    if isinstance(outcome, int):
        assert len(bi.parse_boundary_file("f.geojson", data)["boundaries"]) == outcome
    else:
        assert refused("f.geojson", data) == outcome
    assert time.perf_counter() - t0 < 5


def test_nested_shapefile_parts_are_grouped_quickly():
    shp = multi_ring_shp(nested(bi.MAX_RINGS))
    t0 = time.perf_counter()
    out = bi.parse_boundary_file("f.zip", zipped({"f.shp": shp + shp[100:] * 9}))
    assert len(out["boundaries"]) + len(out["skipped"]) == 10 * bi.MAX_RINGS // 2
    assert time.perf_counter() - t0 < 5


# -- through the station -------------------------------------------------------------


PW = "correct-horse-battery"
PATH = "/api/ops/fields/boundary-file"


@pytest.fixture
def station(tmp_path, monkeypatch):
    monkeypatch.setattr(auth, "ITERATIONS", 1000)
    monkeypatch.setattr(auth, "_failures", {})
    monkeypatch.delenv("OPS_API_TOKEN", raising=False)
    store = create_app_store(seed=False, sqlite_path=str(tmp_path / "ops.sqlite"))
    httpd = ThreadingHTTPServer(("127.0.0.1", 0), OpsHandler)
    threading.Thread(target=httpd.serve_forever, daemon=True).start()
    yield store, f"http://127.0.0.1:{httpd.server_address[1]}"
    httpd.shutdown()


def call(base, path, body=None, token=None):
    headers = {"Content-Type": "application/json", **({"Authorization": f"Bearer {token}"} if token else {})}
    req = urllib.request.Request(base + path, data=json.dumps(body).encode() if body is not None else None, headers=headers)
    try:
        with urllib.request.urlopen(req, timeout=15) as r:
            return r.status, json.loads(r.read())
    except urllib.error.HTTPError as exc:
        return exc.code, json.loads(exc.read())


def upload(name, data):
    return {"filename": name, "content_base64": base64.b64encode(data).decode()}


FIELD = {"field_id": "north", "name": "North quarter", "crop": "canola", "seeded": "2026-05-15",
         "soil": "loam", "lat": 50.45, "lon": -104.6}


def test_parse_then_save_and_nothing_is_stored_by_parsing(station):
    _, base = station
    status, out = call(base, PATH, upload("farm.zip", zipped(shp_files([RING], ["North quarter"]))))
    assert status == 200, out
    assert call(base, "/api/ops/fields")[1]["fields"] == []
    b = out["boundaries"][0]
    assert call(base, "/api/ops/fields", {**FIELD, "lat": b["lat"], "lon": b["lon"], "boundary": b["boundary"]})[0] == 200
    assert call(base, "/api/ops/fields")[1]["fields"][0]["boundary"] == b["boundary"]


def test_a_file_above_the_general_body_limit_still_fits(station):
    _, base = station
    pad = b" " * (bi.MAX_FILE_BYTES - 5000)
    assert call(base, PATH, upload("f.geojson", geojson(poly(RING)) + pad))[0] == 200


@pytest.mark.parametrize("path,length", [("/api/ops/notes", 1_100_000), (PATH, 4_100_000)])
def test_the_larger_body_limit_is_for_this_one_route(station, path, length):
    # Only the length is sent: the station refuses without reading the body, so
    # a client still sending one can get a broken pipe instead of the 413.
    conn = http.client.HTTPConnection(station[1].removeprefix("http://"), timeout=10)
    conn.putrequest("POST", path)
    conn.putheader("Content-Type", "application/json")
    conn.putheader("Content-Length", str(length))
    conn.endheaders()
    assert conn.getresponse().status == 413
    conn.close()


@pytest.mark.parametrize("body,status,code", [
    (upload("f.kml", kml(placemark(BOWTIE))), 400, "self_intersection"),
    (upload("f.kml", b"x" * (bi.MAX_FILE_BYTES + 1)), 413, "file_too_large"),
    ({"filename": "f.kml", "content_base64": "%%%"}, 400, "bad_file"),
    ({"filename": "f.kml", "content_base64": 7}, 400, "bad_file"),
    ({"filename": "f.kml"}, 400, "bad_file"),
    ({"content_base64": "eA=="}, 400, "unsupported_type"),
])
def test_refusals_carry_a_code(station, body, status, code):
    _, base = station
    got, out = call(base, PATH, body)
    assert (got, out["code"]) == (status, code)


def test_a_bad_boundary_cannot_be_saved_by_skipping_the_upload(station):
    _, base = station
    status, out = call(base, "/api/ops/fields", {**FIELD, "boundary": poly(BOWTIE)})
    assert (status, out["code"]) == (400, "self_intersection")
    for junk in ({"type": "Point", "coordinates": [W, S]}, "x", [], {"type": "Polygon", "coordinates": 5}):
        status, out = call(base, "/api/ops/fields", {**FIELD, "boundary": junk})
        assert status == 400 and out["code"] in ("no_polygon", "bad_file"), junk
    assert call(base, "/api/ops/fields")[1]["fields"] == []


def test_a_refusal_reaches_a_client_that_is_still_sending_its_file(station):
    store, base = station
    auth.add_user(store, "vera", PW, "viewer")
    body = upload("f.geojson", b" " * (bi.MAX_FILE_BYTES - 5000))
    for _ in range(5):
        assert call(base, PATH, body)[0] == 401


def test_reading_a_file_needs_the_same_role_as_saving_a_field(station):
    store, base = station
    for name, role in (("vera", "viewer"), ("otto", "operator"), ("agnes", "agronomist")):
        auth.add_user(store, name, PW, role)
    body = upload("f.geojson", geojson(poly(RING)))
    assert call(base, PATH, body)[0] == 401
    got = {}
    for name in ("vera", "otto", "agnes"):
        token = call(base, "/api/ops/auth/login", {"username": name, "password": PW})[1]["token"]
        got[name] = call(base, PATH, body, token)[0]
    assert got == {"vera": 403, "otto": 403, "agnes": 200}
    assert auth.POST_ROLES[PATH] == auth.POST_ROLES["/api/ops/fields"]
