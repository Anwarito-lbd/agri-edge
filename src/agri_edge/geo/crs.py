"""Shapefile .prj text -> WGS84 longitude and latitude. numpy only.

Covers what farm software in Canada exports: geographic WGS84 / NAD83, and
NAD83 or WGS84 projected in transverse Mercator (UTM, Quebec MTM, Alberta 10TM),
Lambert conformal conic (Quebec, Statistics Canada) or web Mercator. Anything
else raises `UnsupportedCrs`: a boundary in the wrong place is worse than a file
that has to be exported again.

NAD83 is taken as WGS84. They differ by 1-2 m in Canada, below the default
treatment buffer. NAD27 is NOT accepted: it is tens to hundreds of metres off
and needs a grid-shift file to correct.

Formulas: EPSG Guidance Note 7-2 (Krueger series for transverse Mercator).
"""

from __future__ import annotations

import math
import re
from dataclasses import dataclass

import numpy as np
import numpy.typing as npt

MAX_PRJ_CHARS = 10_000
_TOKEN = re.compile(r'"([^"]*)"|([A-Za-z_][A-Za-z0-9_]*)|([-+]?[0-9.]+(?:[eE][-+]?[0-9]+)?)|([\[\](),])|\s+|(.)')


class UnsupportedCrs(ValueError):
    """The projection cannot be read, or cannot be converted accurately enough."""


@dataclass(frozen=True)
class Crs:
    name: str
    kind: str                    # geographic | tm | lcc | webmerc
    a: float = 6378137.0         # ellipsoid semi-major axis, metres
    rf: float = 298.257223563    # inverse flattening; 0 = sphere
    lat0: float = 0.0            # degrees
    lon0: float = 0.0
    lat1: float = 0.0            # standard parallels (lcc)
    lat2: float = 0.0
    k0: float = 1.0
    fe: float = 0.0              # false easting / northing, in file units
    fn: float = 0.0
    unit_m: float = 1.0          # metres per file unit

    def to_lonlat(self, x: npt.ArrayLike, y: npt.ArrayLike) -> tuple[np.ndarray, np.ndarray]:
        """File coordinates -> (lon, lat) degrees. Points far outside the projection come back non-finite."""
        xa, ya = np.asarray(x, dtype=np.float64), np.asarray(y, dtype=np.float64)
        if self.kind == "geographic":
            return xa, ya
        e = (xa - self.fe) * self.unit_m
        n = (ya - self.fn) * self.unit_m
        inverse = {"tm": self._tm, "lcc": self._lcc, "webmerc": self._webmerc}[self.kind]
        with np.errstate(all="ignore"):
            lam, phi = inverse(e, n)
            return np.degrees(lam) + self.lon0, np.degrees(phi)

    @property
    def _ecc(self) -> float:
        f = 1 / self.rf if self.rf else 0.0
        return math.sqrt(f * (2 - f))

    def _webmerc(self, e: np.ndarray, n: np.ndarray) -> tuple[np.ndarray, np.ndarray]:
        return e / self.a, np.pi / 2 - 2 * np.arctan(np.exp(-n / self.a))

    def _tm(self, e: np.ndarray, north: np.ndarray) -> tuple[np.ndarray, np.ndarray]:
        f = 1 / self.rf if self.rf else 0.0
        ecc = self._ecc
        n = f / (2 - f)
        b = self.a / (1 + n) * (1 + n**2 / 4 + n**4 / 64)
        # Distance along the meridian from the equator to the latitude of origin.
        h = (n / 2 - 2 * n**2 / 3 + 5 * n**3 / 16 + 41 * n**4 / 180,
             13 * n**2 / 48 - 3 * n**3 / 5 + 557 * n**4 / 1440,
             61 * n**3 / 240 - 103 * n**4 / 140,
             49561 * n**4 / 161280)
        p0 = math.radians(self.lat0)
        q0 = math.asinh(math.tan(p0)) - ecc * math.atanh(ecc * math.sin(p0))
        xi0 = math.atan(math.sinh(q0))
        m0 = b * (xi0 + sum(hk * math.sin(2 * k * xi0) for k, hk in enumerate(h, 1)))

        eta = e / (b * self.k0)
        xi = (north + self.k0 * m0) / (b * self.k0)
        hi = (n / 2 - 2 * n**2 / 3 + 37 * n**3 / 96 - n**4 / 360,
              n**2 / 48 + n**3 / 15 - 437 * n**4 / 1440,
              17 * n**3 / 480 - 37 * n**4 / 840,
              4397 * n**4 / 161280)
        xi_p = xi - sum(hk * np.sin(2 * k * xi) * np.cosh(2 * k * eta) for k, hk in enumerate(hi, 1))
        eta_p = eta - sum(hk * np.cos(2 * k * xi) * np.sinh(2 * k * eta) for k, hk in enumerate(hi, 1))
        beta = np.arcsin(np.sin(xi_p) / np.cosh(eta_p))
        q_iso = np.arcsinh(np.tan(beta))
        q = q_iso
        for _ in range(6):
            q = q_iso + ecc * np.arctanh(ecc * np.tanh(q))
        return np.arcsin(np.tanh(eta_p) / np.cos(beta)), np.arctan(np.sinh(q))

    def _lcc(self, e: np.ndarray, north: np.ndarray) -> tuple[np.ndarray, np.ndarray]:
        ecc = self._ecc

        def m(p: float) -> float:
            return math.cos(p) / math.sqrt(1 - (ecc * math.sin(p)) ** 2)

        def t(p: float) -> float:
            s = ecc * math.sin(p)
            return math.tan(math.pi / 4 - p / 2) / ((1 - s) / (1 + s)) ** (ecc / 2)

        p0, p1, p2 = (math.radians(v) for v in (self.lat0, self.lat1, self.lat2))
        n = math.sin(p1) if p1 == p2 else (math.log(m(p1)) - math.log(m(p2))) / (math.log(t(p1)) - math.log(t(p2)))
        af = self.a * self.k0 * m(p1) / (n * t(p1) ** n)
        r0 = af * t(p0) ** n
        s = math.copysign(1.0, n)
        r = s * np.hypot(e, r0 - north)
        theta = np.arctan2(s * e, s * (r0 - north))
        tt = (r / af) ** (1 / n)
        phi = np.pi / 2 - 2 * np.arctan(tt)
        for _ in range(8):
            es = ecc * np.sin(phi)
            phi = np.pi / 2 - 2 * np.arctan(tt * ((1 - es) / (1 + es)) ** (ecc / 2))
        return theta / n, phi


# -- WKT ---------------------------------------------------------------------------


def _parse_wkt(text: str) -> list:
    """'KEY["a",1,SUB[...]]' -> [KEY, "a", 1.0, [SUB, ...]]. A stack, not recursion: the text is untrusted."""
    root: list = []
    stack = [root]
    pending: str | None = None
    for m in _TOKEN.finditer(text):
        quoted, word, number, punct, junk = m.groups()
        if junk:
            raise UnsupportedCrs("the .prj file is not readable")
        if punct in ("[", "("):
            if pending is None:
                raise UnsupportedCrs("the .prj file is not readable")
            node: list = [pending.upper()]
            stack[-1].append(node)
            stack.append(node)
            pending = None
            continue
        if pending is not None:
            stack[-1].append(pending)
            pending = None
        if punct in ("]", ")"):
            stack.pop()
            if not stack:
                raise UnsupportedCrs("the .prj file is not readable")
        elif quoted is not None:
            stack[-1].append(quoted)
        elif number is not None:
            try:
                stack[-1].append(float(number))
            except ValueError:
                raise UnsupportedCrs("the .prj file is not readable") from None
        elif word is not None:
            pending = word
    if len(stack) != 1 or not root or not isinstance(root[0], list):
        raise UnsupportedCrs("the .prj file is not readable")
    return root[0]


def _child(node: list, key: str) -> list:
    for c in node[1:]:
        if isinstance(c, list) and c[0] == key:
            return c
    raise UnsupportedCrs(f"the .prj file has no {key}")


def _number(node: list, i: int) -> float:
    if len(node) <= i or not isinstance(node[i], float) or not math.isfinite(node[i]):
        raise UnsupportedCrs(f"the .prj file has an unreadable {node[0]}")
    return node[i]


def _key(name: object) -> str:
    return re.sub(r"[^a-z0-9]", "", str(name).lower())


def _is_wgs84_or_nad83(datum: str) -> bool:
    k = _key(datum)
    return any(s in k for s in ("wgs1984", "wgs84", "worldgeodeticsystem1984", "northamerican1983",
                                "northamericandatum1983", "nad83", "canadianspatialreference"))


def parse_prj(text: str) -> Crs:
    """Read a .prj (ESRI or OGC WKT 1). Raises UnsupportedCrs rather than guess."""
    if len(text) > MAX_PRJ_CHARS:
        raise UnsupportedCrs("the .prj file is not readable")
    root = _parse_wkt(text)
    if root[0] == "COMPD_CS":                       # horizontal + height: the height is not used
        root = next((c for c in root[1:] if isinstance(c, list) and c[0] in ("PROJCS", "GEOGCS")), root)
    if root[0] not in ("PROJCS", "GEOGCS"):
        raise UnsupportedCrs(f"unsupported coordinate system type {root[0][:40]}")
    name = str(root[1])[:80] if len(root) > 1 else ""
    geog = root if root[0] == "GEOGCS" else _child(root, "GEOGCS")

    datum = _child(geog, "DATUM")
    datum_name = str(datum[1]) if len(datum) > 1 else ""
    if not _is_wgs84_or_nad83(datum_name):
        raise UnsupportedCrs(f"{name}: datum {datum_name[:60]} is not WGS84 or NAD83")
    spheroid = _child(datum, "SPHEROID")
    a, rf = _number(spheroid, 2), _number(spheroid, 3)
    if not 6.3e6 < a < 6.4e6 or not (rf == 0 or 250 < rf < 350):
        raise UnsupportedCrs(f"{name}: unexpected ellipsoid")
    if any(isinstance(c, list) and c[0] == "PRIMEM" for c in geog[1:]) and _number(_child(geog, "PRIMEM"), 2) != 0:
        raise UnsupportedCrs(f"{name}: prime meridian is not Greenwich")
    if abs(_number(_child(geog, "UNIT"), 2) - math.pi / 180) > 1e-9:
        raise UnsupportedCrs(f"{name}: angles are not in degrees")
    if root is geog:
        return Crs(name, "geographic", a, rf)

    projection = _key((_child(root, "PROJECTION") + [""])[1])
    params = {_key(c[1]): _number(c, 2) for c in root[1:] if isinstance(c, list) and c[0] == "PARAMETER" and len(c) > 1}
    unit_m = _number(_child(root, "UNIT"), 2)
    if not 0 < unit_m < 1e5:
        raise UnsupportedCrs(f"{name}: unexpected length unit")

    def need(key: str) -> float:
        if key not in params:
            raise UnsupportedCrs(f"{name}: the .prj file has no {key}")
        return params[key]

    fe, fn = params.get("falseeasting", 0.0), params.get("falsenorthing", 0.0)
    k0 = params.get("scalefactor", 1.0)
    if not 0.5 < k0 < 2:
        raise UnsupportedCrs(f"{name}: unexpected scale factor")
    if projection in ("transversemercator", "gausskruger"):
        crs = Crs(name, "tm", a, rf, lat0=need("latitudeoforigin"), lon0=need("centralmeridian"),
                  k0=need("scalefactor"), fe=fe, fn=fn, unit_m=unit_m)
    elif projection.startswith("lambertconformalconic"):
        lat0 = need("latitudeoforigin")
        lat1 = lat0 if projection.endswith("1sp") else need("standardparallel1")
        lat2 = params.get("standardparallel2", lat1)
        if not (1 < abs(lat1) < 89 and 1 < abs(lat2) < 89 and lat1 * lat2 > 0 and abs(lat0) < 89):
            raise UnsupportedCrs(f"{name}: unexpected standard parallels")
        crs = Crs(name, "lcc", a, rf, lat0=lat0, lon0=need("centralmeridian"), lat1=lat1, lat2=lat2,
                  k0=k0, fe=fe, fn=fn, unit_m=unit_m)
    elif projection in ("mercatorauxiliarysphere", "popularvisualisationpseudomercator"):
        crs = Crs(name, "webmerc", a, 0.0, lon0=params.get("centralmeridian", 0.0), fe=fe, fn=fn, unit_m=unit_m)
    else:
        raise UnsupportedCrs(f"{name}: projection {projection[:40] or 'unknown'} is not supported")
    if abs(crs.lat0) > 90 or abs(crs.lon0) > 180:
        raise UnsupportedCrs(f"{name}: origin out of range")
    return crs
