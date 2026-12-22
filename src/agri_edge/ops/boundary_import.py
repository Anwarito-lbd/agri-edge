"""Field boundaries from a grower's file: KML, zipped shapefile or GeoJSON.

`parse_boundary_file` turns an upload into WGS84 GeoJSON Polygons to choose from;
it stores nothing. `validate_polygon` is the same geometry check on its own, and
every boundary saved through `agronomy_service.upsert_field` passes it.

The upload is untrusted:

* sizes are capped before and after decompression, and zip members are read in
  memory with a hard limit -- nothing is ever extracted to disk;
* a zip whose entry names climb out of the archive is refused outright;
* XML with a DOCTYPE is refused, so no entity is ever defined or fetched;
* counts (points, rings, outlines) are capped before the quadratic checks.

Every refusal is a `BoundaryError` whose `code` the web app translates
(apps/web/src/lib/boundary-file.ts; its test compares the two lists).
"""

from __future__ import annotations

import io
import json
import re
import zipfile
import zlib
from pathlib import PurePosixPath
from typing import Any, Iterable
from xml.parsers import expat

import numpy as np

from ..geo.crs import Crs, UnsupportedCrs, parse_prj
from ..geo.geofence import polygon_area_m2, project_to_local
from ..prescription.shapefile import read_dbf, read_polygons

# 3 MB is 4 MB once base64-encoded, which stays under the 4.5 MB request limit
# of the hosted web app. Farm-wide exports are normally well below 1 MB.
MAX_FILE_BYTES = 3_000_000
MAX_UNZIPPED_BYTES = 20_000_000
MAX_ZIP_ENTRIES = 200
MAX_OUTLINES = 500
MAX_VERTICES = 5_000             # per outline; driving a quarter section with a 1 Hz GPS logs about 1 200
MAX_RINGS = 100                  # per outline
MAX_FILE_VERTICES = 50_000
MAX_FILE_RINGS = 2_000
# Work allowance for the crossing test. A square with 5 000 GPS points needs
# about 310 pairs per point; only a shape built to be slow needs far more.
PAIRS_PER_VERTEX = 600

# A garden plot to about eight sections. Outside that it is a digitising slip or
# a county, and the prescription grid is built cell by cell over the whole area.
MIN_AREA_HA = 0.05
MAX_AREA_HA = 2_000.0

ERROR_CODES = {
    "unsupported_type": "Use a .kml, .zip (shapefile) or .geojson file. Save a .kmz as .kml, and zip a .shp with its .shx, .dbf and .prj.",
    "file_too_large": f"The file is larger than {MAX_FILE_BYTES // 1_000_000} MB.",
    "zip_too_big": f"The zip unpacks to more than {MAX_UNZIPPED_BYTES // 1_000_000} MB.",
    "unsafe_zip": "The zip has unsafe file names, encryption, too many files or an unusual compression method.",
    "no_shapefile": "The zip has no .shp file in it.",
    "bad_file": "The file is damaged or is not what its name says.",
    "xml_entities": "The KML contains a DOCTYPE, which is not accepted.",
    "unsupported_crs": "The file's coordinate system is not supported. Export it again in WGS84 (latitude/longitude).",
    "missing_prj": "The shapefile has no .prj file and its coordinates are not degrees. Include the .prj, or export in WGS84.",
    "no_polygon": "No field outline (polygon) was found.",
    "too_complex": f"Too many points or outlines (limits: {MAX_VERTICES} points per field, {MAX_OUTLINES} outlines per file).",
    "too_few_points": "The outline needs at least three different points.",
    "out_of_range": "The coordinates are not valid latitudes and longitudes.",
    "self_intersection": "The outline crosses or touches itself, or a hole is not inside it.",
    "area_too_small": f"The outline is smaller than {MIN_AREA_HA} ha.",
    "area_too_large": f"The outline is larger than {MAX_AREA_HA:g} ha.",
}

# Attribute columns that hold a field's name, best first.
_NAME_KEYS = ("field_name", "fieldname", "name", "nom", "nom_champ", "field", "champ", "label", "description")

Rings = list[np.ndarray]
Outline = tuple[str | None, Rings]


class BoundaryError(ValueError):
    def __init__(self, code: str, detail: str = "") -> None:
        super().__init__(ERROR_CODES[code] + (f" ({detail})" if detail else ""))
        self.code = code


# -- entry points --------------------------------------------------------------------


def parse_boundary_file(filename: str, data: bytes) -> dict[str, Any]:
    """Read an upload. Only the extension of `filename` is used.

    {"format", "crs", "warnings", "boundaries": [{"name", "boundary", "area_ha",
    "lat", "lon"}], "skipped": [{"name", "code"}]}. Raises BoundaryError when
    nothing in the file can be used.
    """
    ext = PurePosixPath(filename.lower()).suffix
    readers = {".kml": ("kml", _read_kml), ".zip": ("shapefile", _read_zip),
               ".geojson": ("geojson", _read_geojson), ".json": ("geojson", _read_geojson)}
    if ext not in readers:
        raise BoundaryError("unsupported_type")
    if len(data) > MAX_FILE_BYTES:
        raise BoundaryError("file_too_large")
    fmt, reader = readers[ext]
    outlines, crs, warnings = reader(data)
    if not outlines:
        raise BoundaryError("no_polygon")
    if (len(outlines) > MAX_OUTLINES or sum(len(rings) for _, rings in outlines) > MAX_FILE_RINGS
            or sum(len(r) for _, rings in outlines for r in rings) > MAX_FILE_VERTICES):
        raise BoundaryError("too_complex")

    good, skipped, first = [], [], None
    for name, rings in outlines:
        try:
            geom, area_ha, lat, lon = _check(rings)
        except BoundaryError as exc:
            first = first or exc
            skipped.append({"name": name, "code": exc.code})
            continue
        good.append({"name": name, "boundary": geom, "area_ha": round(area_ha, 3),
                     "lat": round(lat, 6), "lon": round(lon, 6)})
    if not good and first is not None:
        raise first
    return {"format": fmt, "crs": crs, "warnings": warnings, "boundaries": good, "skipped": skipped}


def validate_polygon(geom: Any) -> dict[str, Any]:
    """Check one GeoJSON Polygon (WGS84) and return it closed, rounded and cleaned."""
    if not isinstance(geom, dict) or geom.get("type") != "Polygon":
        raise BoundaryError("no_polygon")
    return _check(_json_rings(geom.get("coordinates")))[0]


# -- geometry ------------------------------------------------------------------------


def _check(rings: Rings) -> tuple[dict[str, Any], float, float, float]:
    """(GeoJSON Polygon, hectares, centre lat, centre lon) of lon/lat rings, first one the outline."""
    if not rings:
        raise BoundaryError("too_few_points")
    if len(rings) > MAX_RINGS or sum(len(r) for r in rings) > MAX_VERTICES:
        raise BoundaryError("too_complex")
    snapped = []
    for ring in rings:
        # Written so that NaN fails too.
        if not (np.all(np.abs(ring[:, 0]) <= 180) and np.all(np.abs(ring[:, 1]) <= 90)):
            raise BoundaryError("out_of_range")
        # 1e-7 degree is about 1 cm, the precision the rest of the station keeps.
        # As integers, the crossing tests below are exact.
        p = np.rint(ring * 1e7).astype(np.int64)
        p = p[np.any(p != np.roll(p, -1, axis=0), axis=1)]       # repeated points, closing point included
        if len(np.unique(p, axis=0)) < 3:
            raise BoundaryError("too_few_points")
        snapped.append(p)
    lo, hi = snapped[0].min(axis=0), snapped[0].max(axis=0)
    if (hi - lo).max() > 10_000_000 or any(np.abs(p - lo).max() > 20_000_000 for p in snapped):
        raise BoundaryError("area_too_large")                    # also keeps the products inside int64
    local = [p - lo for p in snapped]
    if _crosses(local):
        raise BoundaryError("self_intersection")
    for i, hole in enumerate(local[1:], 1):
        inside = _within(hole, local)
        inside[i] = False
        if not inside[0] or inside[1:].any():                    # in the field, and in no other hole
            raise BoundaryError("self_intersection")

    origin = (lo[1] / 1e7, lo[0] / 1e7)
    areas = [abs(polygon_area_m2(project_to_local(p[:, 1] / 1e7, p[:, 0] / 1e7, origin))) for p in snapped]
    area_ha = (areas[0] - sum(areas[1:])) / 10_000
    if area_ha < MIN_AREA_HA:
        raise BoundaryError("area_too_small")
    if area_ha > MAX_AREA_HA:
        raise BoundaryError("area_too_large")
    coords = [[[x / 1e7, y / 1e7] for x, y in [*p.tolist(), p[0].tolist()]] for p in snapped]
    centre = (lo + hi) / 2e7
    return {"type": "Polygon", "coordinates": coords}, area_ha, float(centre[1]), float(centre[0])


def _crosses(rings: Rings) -> bool:
    """Does a ring cross or touch itself, or cross or run along another one?

    Two rings may meet at a point: a hole may touch the field's edge.
    """
    for p in rings:                                              # a spike: out and straight back
        u, v = np.roll(p, 1, axis=0) - p, np.roll(p, -1, axis=0) - p
        if np.any((u[:, 0] * v[:, 1] == u[:, 1] * v[:, 0]) & ((u * v).sum(axis=1) > 0)):
            return True
    a = np.concatenate(rings)
    b = np.concatenate([np.roll(p, -1, axis=0) for p in rings])
    ring = np.concatenate([np.full(len(p), i) for i, p in enumerate(rings)])
    nth = np.concatenate([np.arange(len(p)) for p in rings])
    size = np.concatenate([np.full(len(p), len(p)) for p in rings])

    # Only segments whose x ranges overlap can meet. Sweep along whichever axis
    # leaves fewer such pairs: a strip surveyed along one axis has almost none
    # along the other.
    low, high = np.minimum(a, b), np.maximum(a, b)
    pairs = [int(np.searchsorted(np.sort(low[:, k]), high[:, k], side="right").sum()) for k in (0, 1)]
    if min(pairs) - len(a) * (len(a) + 1) // 2 > PAIRS_PER_VERTEX * len(a):
        raise BoundaryError("too_complex")
    if pairs[1] < pairs[0]:
        a, b, low, high = a[:, ::-1], b[:, ::-1], low[:, ::-1], high[:, ::-1]
    order = np.argsort(low[:, 0], kind="stable")
    a, b, low, high, ring, nth, size = (v[order] for v in (a, b, low, high, ring, nth, size))
    last = np.searchsorted(low[:, 0], high[:, 0], side="right")  # beyond this, nothing overlaps

    def side(p: np.ndarray, q: np.ndarray, r: np.ndarray) -> np.ndarray:
        return np.sign((q[..., 0] - p[..., 0]) * (r[..., 1] - p[..., 1])
                       - (q[..., 1] - p[..., 1]) * (r[..., 0] - p[..., 0]))

    count = np.maximum(last - np.arange(1, len(a) + 1), 0)       # later segments that overlap this one in x
    done = np.concatenate([[0], np.cumsum(count)])
    start = 0
    while start < len(a):                                        # about a million pairs at a time
        stop = max(int(np.searchsorted(done, done[start] + 1_000_000, side="right")) - 1, start + 1)
        i = np.repeat(np.arange(start, stop), count[start:stop])
        j = i + 1 + np.arange(len(i)) - (done[i] - done[start])
        start = stop
        near = (low[j, 1] <= high[i, 1]) & (high[j, 1] >= low[i, 1])
        i, j = i[near], j[near]
        same = ring[j] == ring[i]
        gap = np.abs(nth[j] - nth[i])
        keep = ~(same & ((gap == 1) | (gap == size[i] - 1)))     # neighbours share a point by design
        i, j, same = i[keep], j[keep], same[keep]
        s1, s2 = side(a[i], b[i], a[j]), side(a[i], b[i], b[j])
        s3, s4 = side(a[j], b[j], a[i]), side(a[j], b[j], b[i])
        meet = (s1 * s2 <= 0) & (s3 * s4 <= 0)
        cross = (s1 * s2 < 0) & (s3 * s4 < 0)
        shared = np.minimum(high[j], high[i]) - np.maximum(low[j], low[i])
        along = (s1 == 0) & (s2 == 0) & (shared.max(axis=1, initial=0) > 0)
        if np.any(np.where(same, meet, cross | along)):
            return True
    return False


def _within(ring: np.ndarray, others: Rings) -> np.ndarray:
    """For each of `others`: is `ring` inside it, given that they do not cross? Judged by up to 8 edge midpoints."""
    pick = np.linspace(0, len(ring) - 1, min(8, len(ring))).astype(int)
    mid = (ring[pick] + np.roll(ring, -1, axis=0)[pick]) / 2.0
    x, y = mid[:, :1], mid[:, 1:]
    x1, y1 = np.concatenate(others).T
    x2, y2 = np.concatenate([np.roll(o, -1, axis=0) for o in others]).T
    with np.errstate(all="ignore"):
        hit = ((y1 > y) != (y2 > y)) & (x < (x2 - x1) * (y - y1) / (y2 - y1) + x1)
    first = np.cumsum([0] + [len(o) for o in others[:-1]])
    return np.mean(np.add.reduceat(hit.astype(np.int64), first, axis=1) % 2, axis=0) > 0.5


def _group_rings(rings: Rings) -> list[Rings]:
    """Sort one record's rings into [outline, hole, hole...] by nesting, not by winding."""
    rings = [r for r in rings if len(r) >= 3]
    if len(rings) > MAX_RINGS or sum(len(r) for r in rings) > MAX_FILE_VERTICES:
        raise BoundaryError("too_complex")
    rings.sort(key=lambda r: abs(polygon_area_m2(r - r[0])), reverse=True)
    groups: list[Rings] = []
    owner: dict[int, list[np.ndarray]] = {}
    for i, r in enumerate(rings):
        around: list[int] = np.flatnonzero(_within(r, rings[:i])).tolist() if i else []
        if len(around) % 2:
            owner[around[-1]].append(r)                     # the smallest ring around it
        else:
            owner[i] = [r]
            groups.append(owner[i])
    return groups


# -- names ---------------------------------------------------------------------------


def _clean_name(value: Any) -> str | None:
    text = " ".join(re.sub(r"[\x00-\x1f\x7f]", " ", str(value if value is not None else "")).split())
    return text[:80] or None


def _name_from(attributes: Any) -> str | None:
    if not isinstance(attributes, dict):
        return None
    lower = {str(k).strip().lower(): v for k, v in attributes.items()}
    return next((n for k in _NAME_KEYS if (n := _clean_name(lower.get(k)))), None)


def _parts(name: str | None, polygons: list[Rings]) -> list[Outline]:
    if len(polygons) < 2 or name is None:
        return [(name, p) for p in polygons]
    return [(f"{name} ({i}/{len(polygons)})", p) for i, p in enumerate(polygons, 1)]


# -- GeoJSON -------------------------------------------------------------------------


def _array(points: Iterable[tuple[float, float]]) -> np.ndarray:
    ring = np.array(list(points), dtype=np.float64).reshape(-1, 2)
    if not np.all(np.isfinite(ring)):
        raise BoundaryError("bad_file")
    return ring


def _json_rings(coordinates: Any) -> Rings:
    try:
        if not isinstance(coordinates, list):
            raise TypeError
        return [_array((float(p[0]), float(p[1])) for p in ring) for ring in coordinates]
    except (TypeError, KeyError, IndexError, OverflowError):
        raise BoundaryError("bad_file") from None
    except ValueError as exc:
        raise exc if isinstance(exc, BoundaryError) else BoundaryError("bad_file") from None


def _read_geojson(data: bytes) -> tuple[list[Outline], str | None, list[str]]:
    try:
        root = json.loads(data.decode("utf-8-sig"))
    except (ValueError, RecursionError):
        raise BoundaryError("bad_file") from None
    if not isinstance(root, dict):
        raise BoundaryError("bad_file")
    if root.get("crs"):                              # pre-2016 GeoJSON could name another system
        crs = json.dumps(root["crs"]).upper()
        if not re.search(r"CRS84|EPSG:+(\d+(\.\d+)*:+)?(4326|4269)\b", crs):
            raise BoundaryError("unsupported_crs")
    features = root.get("features") if root.get("type") == "FeatureCollection" else [root]
    if not isinstance(features, list):
        raise BoundaryError("bad_file")
    out: list[Outline] = []
    for f in features:
        if not isinstance(f, dict):
            raise BoundaryError("bad_file")
        geom: Any = f
        name = None
        if f.get("type") == "Feature":
            geom, name = f.get("geometry"), _name_from(f.get("properties"))
            if geom is None:
                continue
            if not isinstance(geom, dict):
                raise BoundaryError("bad_file")
        if geom.get("type") == "Polygon":
            out.append((name, _json_rings(geom.get("coordinates"))))
        elif geom.get("type") == "MultiPolygon":
            polygons = geom.get("coordinates")
            if not isinstance(polygons, list):
                raise BoundaryError("bad_file")
            out += _parts(name, [_json_rings(p) for p in polygons])
    return out, None, []


# -- KML -----------------------------------------------------------------------------


class _KmlReader:
    """Collects Placemark names and Polygon rings from expat events. No tree is built."""

    def __init__(self) -> None:
        self.outlines: list[Outline] = []
        self.name: str | None = None
        self.polygons: list[Rings] = []
        self.outer: list[np.ndarray] = []
        self.holes: list[np.ndarray] = []
        self.in_placemark = self.in_hole = False
        self.in_polygon = False
        self.text: list[str] | None = None
        self.depth = 0
        self.placemark_depth = 0

    def start(self, tag: str, _attrs: Any) -> None:
        self.depth += 1
        tag = tag.rpartition(":")[2]
        if tag == "Placemark":
            self.in_placemark, self.placemark_depth = True, self.depth
            self.name, self.polygons = None, []
        elif tag == "Polygon":
            self.in_polygon, self.outer, self.holes = True, [], []
        elif tag in ("innerBoundaryIs", "outerBoundaryIs"):
            self.in_hole = tag == "innerBoundaryIs"
        elif (tag == "coordinates" and self.in_polygon) or (
                tag == "name" and self.in_placemark and self.depth == self.placemark_depth + 1):
            self.text = []

    def data(self, chunk: str) -> None:
        if self.text is not None:
            self.text.append(chunk)

    def end(self, tag: str) -> None:
        self.depth -= 1
        tag = tag.rpartition(":")[2]
        text = "".join(self.text) if self.text is not None else ""
        if tag == "coordinates" and self.in_polygon and self.text is not None:
            try:
                ring = _array((float(x), float(y)) for x, y, *_ in (p.split(",") for p in text.split()))
            except ValueError:                       # BoundaryError included
                raise BoundaryError("bad_file") from None
            (self.holes if self.in_hole else self.outer).append(ring)
            self.text = None
        elif tag == "name" and self.text is not None and not self.in_polygon:
            self.name, self.text = _clean_name(text), None
        elif tag == "Polygon":
            self.in_polygon = False
            polygon = self.outer[:1] + self.holes
            if self.in_placemark:
                self.polygons.append(polygon)
            else:
                self.outlines.append((None, polygon))
        elif tag == "Placemark":
            self.in_placemark = False
            self.outlines += _parts(self.name, self.polygons)


def _read_kml(data: bytes) -> tuple[list[Outline], str | None, list[str]]:
    def refuse(*_: Any) -> None:
        raise BoundaryError("xml_entities")

    kml = _KmlReader()
    parser = expat.ParserCreate()
    parser.StartDoctypeDeclHandler = refuse          # entities can only be declared inside one
    parser.StartElementHandler = kml.start
    parser.CharacterDataHandler = kml.data
    parser.EndElementHandler = kml.end
    try:
        parser.Parse(data, True)
    except (expat.ExpatError, LookupError, UnicodeError):
        raise BoundaryError("bad_file") from None
    return kml.outlines, None, []                    # KML is WGS84 by definition


# -- zipped shapefile ----------------------------------------------------------------


def _unsafe_name(name: str) -> bool:
    return ("\0" in name or name.startswith(("/", "\\")) or re.match(r"[A-Za-z]:", name) is not None
            or ".." in re.split(r"[\\/]", name))


def _open_zip(data: bytes) -> tuple[zipfile.ZipFile, dict[str, zipfile.ZipInfo]]:
    """The archive and its {lower-case path: entry}, after every check its directory allows."""
    try:
        z = zipfile.ZipFile(io.BytesIO(data))
    except (zipfile.BadZipFile, ValueError, NotImplementedError, OSError):
        raise BoundaryError("bad_file") from None
    infos = z.infolist()
    # orig_filename: `filename` has already had backslashes and NULs rewritten.
    if len(infos) > MAX_ZIP_ENTRIES or any(
            _unsafe_name(i.orig_filename) or i.flag_bits & 0x1
            or i.compress_type not in (zipfile.ZIP_STORED, zipfile.ZIP_DEFLATED) for i in infos):
        raise BoundaryError("unsafe_zip")
    if sum(i.file_size for i in infos) > MAX_UNZIPPED_BYTES:
        raise BoundaryError("zip_too_big")
    return z, {i.filename.lower(): i for i in infos if not i.is_dir()}


def _member(z: zipfile.ZipFile, info: zipfile.ZipInfo) -> bytes:
    """Read one entry, never more than the limit whatever its header claims."""
    try:
        with z.open(info) as fh:
            data = fh.read(MAX_UNZIPPED_BYTES + 1)
    except (zipfile.BadZipFile, zlib.error, EOFError, ValueError, RuntimeError, NotImplementedError, OSError):
        raise BoundaryError("bad_file") from None
    if len(data) > MAX_UNZIPPED_BYTES:
        raise BoundaryError("zip_too_big")
    return data


def _read_zip(data: bytes) -> tuple[list[Outline], str | None, list[str]]:
    z, files = _open_zip(data)
    layers = [p for p in files if p.endswith(".shp") and not p.startswith("__macosx/")]
    if not layers:
        raise BoundaryError("no_shapefile")
    out: list[Outline] = []
    crs_name: str | None = None
    warnings: list[str] = []
    for path in layers:
        def sibling(ext: str, stem: str = path[:-4]) -> bytes | None:
            info = files.get(stem + ext)
            return _member(z, info) if info else None

        try:
            records = read_polygons(_member(z, files[path]))
        except BoundaryError:
            raise
        except ValueError:
            raise BoundaryError("bad_file") from None
        if records is None:                          # points or lines
            continue
        if sum(len(rings) for rings in records) > MAX_FILE_RINGS:
            raise BoundaryError("too_complex")
        crs = _crs_of(sibling(".prj"), records)
        if crs is None:
            warnings = ["no_prj"]
        else:
            crs_name = crs_name or crs.name
        names = _names_of(sibling(".dbf"), sibling(".cpg"))
        for i, rings in enumerate(records):
            groups = _group_rings([_to_lonlat(crs, r) for r in rings])
            out += _parts(names[i] if i < len(names) else None, groups)
    return out, crs_name, warnings


def _crs_of(prj: bytes | None, records: list[Rings]) -> Crs | None:
    """None = no .prj, but the numbers can only be degrees. The caller warns, and the map shows the result."""
    if prj is not None:
        try:
            return parse_prj(prj.decode("utf-8-sig", "replace"))
        except UnsupportedCrs as exc:
            raise BoundaryError("unsupported_crs", str(exc)) from None
    for rings in records:
        for r in rings:
            if len(r) and not (np.all(np.abs(r[:, 0]) <= 180) and np.all(np.abs(r[:, 1]) <= 90)):
                raise BoundaryError("missing_prj")
    return None


def _to_lonlat(crs: Crs | None, ring: np.ndarray) -> np.ndarray:
    if not np.all(np.isfinite(ring)):
        raise BoundaryError("bad_file")
    if crs is None:
        return ring
    ll = np.column_stack(crs.to_lonlat(ring[:, 0], ring[:, 1]))
    if not np.all(np.isfinite(ll)):
        raise BoundaryError("out_of_range")
    return ll


def _names_of(dbf: bytes | None, cpg: bytes | None) -> list[str | None]:
    """Names are a convenience: a damaged .dbf costs the names, not the outlines."""
    if dbf is None:
        return []
    utf8 = cpg is not None and re.search(rb"utf-?8|65001", cpg.lower()) is not None
    try:
        return [_name_from(row) for row in read_dbf(dbf, "utf-8" if utf8 else None)]
    except ValueError:
        return []
