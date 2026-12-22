"""ESRI polygon shapefile writer and reader.

Writing: one polygon per applicable cell, with RATE and UNIT attributes, in WGS84
(EPSG:4326, .prj included). Outer rings are written clockwise, as the
shapefile specification requires (GeoJSON is the opposite). Reading: `read_polygons`,
`read_dbf`, for field boundaries exported by farm software.

Spec: ESRI Shapefile Technical Description (1998); dBase III for the .dbf.
"""

from __future__ import annotations

import struct
from datetime import date

import numpy as np

WGS84_PRJ = ('GEOGCS["GCS_WGS_1984",DATUM["D_WGS_1984",SPHEROID["WGS_1984",6378137.0,'
             '298.257223563]],PRIMEM["Greenwich",0.0],UNIT["Degree",0.0174532925199433]]')
SHAPE_POLYGON = 5


def _signed_area(ring: list[tuple[float, float]]) -> float:
    return sum(x1 * y2 - x2 * y1 for (x1, y1), (x2, y2) in zip(ring, ring[1:] + ring[:1])) / 2


def _clockwise(ring: list[tuple[float, float]]) -> list[tuple[float, float]]:
    ring = ring[:-1] if ring[0] == ring[-1] else ring
    if _signed_area(ring) > 0:          # counter-clockwise -> reverse
        ring = ring[::-1]
    return ring + [ring[0]]


def _header(file_len_words: int, bbox: tuple[float, float, float, float]) -> bytes:
    return (struct.pack(">i5ii", 9994, 0, 0, 0, 0, 0, file_len_words)
            + struct.pack("<ii4d4d", 1000, SHAPE_POLYGON, *bbox, 0.0, 0.0, 0.0, 0.0))


def write(polygons: list[list[tuple[float, float]]], records: list[dict],
          fields: list[tuple[str, str, int, int]]) -> dict[str, bytes]:
    """polygons: outer rings of (x=lon, y=lat); fields: (name, 'N'|'C', length, decimals).
    Returns {'.shp': ..., '.shx': ..., '.dbf': ..., '.prj': ..., '.cpg': ...}."""
    if len(polygons) != len(records):
        raise ValueError("one record per polygon")
    rings = [_clockwise(list(p)) for p in polygons]
    xs = [x for r in rings for x, _ in r] or [0.0]
    ys = [y for r in rings for _, y in r] or [0.0]
    bbox = (min(xs), min(ys), max(xs), max(ys))

    shp_recs, shx_recs, offset = [], [], 50
    for i, ring in enumerate(rings, start=1):
        rx = [x for x, _ in ring]
        ry = [y for _, y in ring]
        content = struct.pack("<i4dii", SHAPE_POLYGON, min(rx), min(ry), max(rx), max(ry), 1, len(ring))
        content += struct.pack("<i", 0)
        content += b"".join(struct.pack("<2d", x, y) for x, y in ring)
        words = len(content) // 2
        shp_recs.append(struct.pack(">ii", i, words) + content)
        shx_recs.append(struct.pack(">ii", offset, words))
        offset += 4 + words
    shp_body = b"".join(shp_recs)
    shp = _header(50 + len(shp_body) // 2, bbox) + shp_body
    shx = _header(50 + 4 * len(rings), bbox) + b"".join(shx_recs)
    return {".shp": shp, ".shx": shx, ".dbf": _dbf(records, fields),
            ".prj": WGS84_PRJ.encode("ascii"), ".cpg": b"UTF-8"}


def _dbf(records: list[dict], fields: list[tuple[str, str, int, int]]) -> bytes:
    today = date.today()
    rec_size = 1 + sum(f[2] for f in fields)
    header_size = 32 + 32 * len(fields) + 1
    out = struct.pack("<BBBBIHH20x", 0x03, today.year - 1900, today.month, today.day,
                      len(records), header_size, rec_size)
    for name, ftype, length, dec in fields:
        if len(name) > 10:
            raise ValueError(f"dBase field names are at most 10 characters: {name}")
        out += struct.pack("<11sc4xBB14x", name.encode("ascii"), ftype.encode("ascii"), length, dec)
    out += b"\x0d"
    for rec in records:
        row = b" "
        for name, ftype, length, dec in fields:
            v = rec.get(name)
            if ftype == "N":
                s = "" if v is None else f"{float(v):.{dec}f}"
                if len(s) > length:
                    raise ValueError(f"{name}={v} does not fit N({length},{dec})")
                row += s.rjust(length).encode("ascii")
            else:
                row += str(v or "").encode("utf-8")[:length].ljust(length)
        out += row
    return out + b"\x1a"


# -- reading -----------------------------------------------------------------------

_POLYGON_TYPES = {5: "Polygon", 15: "PolygonZ", 25: "PolygonM"}


def read_polygons(shp: bytes) -> list[list[np.ndarray]] | None:
    """.shp bytes -> one entry per record, each a list of (N, 2) rings in file units.

    None if the layer holds points or lines. Heights and measures are dropped.
    Rings come back as stored; which ones are holes is for the caller to decide,
    because exporters disagree about winding. Every count is checked against the
    bytes that are really there before it is used. Raises ValueError.
    """
    if len(shp) < 100 or struct.unpack_from(">i", shp)[0] != 9994:
        raise ValueError("not a shapefile")
    if struct.unpack_from("<i", shp, 32)[0] not in _POLYGON_TYPES:
        return None
    out: list[list[np.ndarray]] = []
    pos = 100
    while pos < len(shp):
        if pos + 12 > len(shp):
            raise ValueError("shapefile is truncated")
        end = pos + 8 + 2 * struct.unpack_from(">i", shp, pos + 4)[0]
        if end < pos + 12 or end > len(shp):
            raise ValueError("shapefile is truncated")
        kind = struct.unpack_from("<i", shp, pos + 8)[0]
        if kind == 0:                                   # null shape: keeps its place in the .dbf
            out.append([])
        elif kind in _POLYGON_TYPES:
            if end < pos + 52:
                raise ValueError("shapefile record is too short")
            n_parts, n_points = struct.unpack_from("<2i", shp, pos + 44)
            points_at = pos + 52 + 4 * n_parts
            if n_parts < 0 or n_points < 0 or points_at + 16 * n_points > end:
                raise ValueError("shapefile record is damaged")
            starts = [*struct.unpack_from(f"<{n_parts}i", shp, pos + 52), n_points]
            if starts[0] != 0 or any(b < a for a, b in zip(starts, starts[1:])):
                raise ValueError("shapefile record is damaged")
            pts = np.frombuffer(shp, dtype="<f8", count=2 * n_points, offset=points_at).reshape(-1, 2)
            out.append([pts[a:b] for a, b in zip(starts, starts[1:])])
        else:
            raise ValueError("shapefile record is damaged")
        pos = end
    return out


def read_dbf(dbf: bytes, encoding: str | None = None) -> list[dict[str, str]]:
    """.dbf bytes -> one {column: text} per record, in .shp order. Raises ValueError.

    Without a known encoding: UTF-8 if the bytes are valid UTF-8, else Windows-1252.
    """
    if len(dbf) < 33:
        raise ValueError("not a dBase file")
    count, header, size = struct.unpack_from("<IHH", dbf, 4)
    columns, at, offset = [], 32, 1
    while at + 32 <= min(header, len(dbf)) and dbf[at] != 0x0D:
        length = dbf[at + 16]
        columns.append((dbf[at:at + 11].split(b"\0")[0].decode("latin-1").strip(), offset, length))
        offset += length
        at += 32
    if not columns or size < offset or header + size * count > len(dbf):
        raise ValueError("dBase file is damaged")

    def text(raw: bytes) -> str:
        if encoding:
            return raw.decode(encoding, "replace").strip()
        try:
            return raw.decode("utf-8").strip()
        except UnicodeDecodeError:
            return raw.decode("cp1252", "replace").strip()

    rows = (dbf[header + i * size:header + (i + 1) * size] for i in range(count))
    return [{name: text(row[a:a + n].rstrip(b"\0 ")) for name, a, n in columns} for row in rows]
