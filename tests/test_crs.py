"""Reading a shapefile's .prj and turning its metres into WGS84 degrees.

The expected values are the worked examples published in EPSG Guidance Note 7-2,
so the projection code is checked against somebody else's arithmetic. UTM and
MTM are additionally checked against Snyder's series (USGS PP 1395), which is a
different derivation from the one under test.
"""

from __future__ import annotations

import math

import pytest

from agri_edge.geo.crs import Crs, UnsupportedCrs, parse_prj

GEOGCS_NAD83 = ('GEOGCS["GCS_North_American_1983",DATUM["D_North_American_1983",'
                'SPHEROID["GRS_1980",6378137.0,298.257222101]],PRIMEM["Greenwich",0.0],'
                'UNIT["Degree",0.0174532925199433]]')


def tm_prj(name="NAD_1983_UTM_Zone_14N", lon0=-99.0, k0=0.9996, fe=500000.0, geogcs=GEOGCS_NAD83,
           unit='UNIT["Meter",1.0]'):
    return (f'PROJCS["{name}",{geogcs},PROJECTION["Transverse_Mercator"],'
            f'PARAMETER["False_Easting",{fe}],PARAMETER["False_Northing",0.0],'
            f'PARAMETER["Central_Meridian",{lon0}],PARAMETER["Scale_Factor",{k0}],'
            f'PARAMETER["Latitude_Of_Origin",0.0],{unit}]')


def snyder_tm(lat, lon, lon0, k0=0.9996, fe=500000.0, a=6378137.0, rf=298.257222101):
    """Forward transverse Mercator, Snyder eq. 8-9..8-13. Good to ~1 cm inside a zone."""
    f = 1 / rf
    e2 = f * (2 - f)
    ep2 = e2 / (1 - e2)
    p = math.radians(lat)
    n = a / math.sqrt(1 - e2 * math.sin(p) ** 2)
    t = math.tan(p) ** 2
    c = ep2 * math.cos(p) ** 2
    aa = math.radians(lon - lon0) * math.cos(p)
    m = a * ((1 - e2 / 4 - 3 * e2**2 / 64 - 5 * e2**3 / 256) * p
             - (3 * e2 / 8 + 3 * e2**2 / 32 + 45 * e2**3 / 1024) * math.sin(2 * p)
             + (15 * e2**2 / 256 + 45 * e2**3 / 1024) * math.sin(4 * p)
             - (35 * e2**3 / 3072) * math.sin(6 * p))
    x = k0 * n * (aa + (1 - t + c) * aa**3 / 6
                  + (5 - 18 * t + t * t + 72 * c - 58 * ep2) * aa**5 / 120)
    y = k0 * (m + n * math.tan(p) * (aa**2 / 2 + (5 - t + 9 * c + 4 * c * c) * aa**4 / 24
              + (61 - 58 * t + t * t + 600 * c - 330 * ep2) * aa**6 / 720))
    return x + fe, y


def dms(d, m, s=0.0):
    return math.copysign(abs(d) + m / 60 + s / 3600, d)


# -- EPSG Guidance Note 7-2 worked examples ------------------------------------------


def test_transverse_mercator_matches_the_epsg_worked_example():
    crs = Crs("OSGB36 / British National Grid", "tm", a=6377563.396, rf=299.32496, lat0=49.0, lon0=-2.0,
              k0=0.9996012717, fe=400000.0, fn=-100000.0)
    lon, lat = crs.to_lonlat([577274.99], [69740.50])
    assert lat[0] == pytest.approx(50.5, abs=2e-7)
    assert lon[0] == pytest.approx(0.5, abs=2e-7)


def test_lambert_two_parallels_matches_the_epsg_worked_example():
    ft = 0.304800609601219
    crs = Crs("NAD27 / Texas South Central", "lcc", a=6378206.4, rf=294.9786982, lat0=dms(27, 50), lon0=-99.0,
              lat1=dms(28, 23), lat2=dms(30, 17), fe=2000000.0, fn=0.0, unit_m=ft)
    lon, lat = crs.to_lonlat([2963503.91], [254759.80])
    assert lat[0] == pytest.approx(28.5, abs=2e-7)
    assert lon[0] == pytest.approx(-96.0, abs=2e-7)


def test_lambert_one_parallel_matches_the_epsg_worked_example():
    crs = Crs("JAD69 / Jamaica National Grid", "lcc", a=6378206.4, rf=294.9786982, lat0=18.0, lon0=-77.0,
              lat1=18.0, lat2=18.0, fe=250000.0, fn=150000.0)
    lon, lat = crs.to_lonlat([255966.58], [142493.51])
    assert lat[0] == pytest.approx(dms(17, 55, 55.80), abs=2e-7)
    assert lon[0] == pytest.approx(dms(-76, 56, 37.26), abs=2e-7)


def test_web_mercator_matches_the_epsg_worked_example():
    crs = Crs("WGS 84 / Pseudo-Mercator", "webmerc")
    lon, lat = crs.to_lonlat([-11169055.58], [2800000.00])
    assert lat[0] == pytest.approx(dms(24, 22, 54.433), abs=2e-7)
    assert lon[0] == pytest.approx(dms(-100, 20, 0.0), abs=2e-7)


# -- the .prj files Canadian farm software writes ------------------------------------


@pytest.mark.parametrize("prj,lat,lon,lon0,k0,fe", [
    (tm_prj(), 49.9, -97.1, -99.0, 0.9996, 500000.0),                                          # Manitoba
    (tm_prj("NAD_1983_CSRS_UTM_Zone_13N", -105.0), 52.1, -106.6, -105.0, 0.9996, 500000.0),    # Saskatchewan
    (tm_prj("NAD_1983_CSRS_MTM_8", -73.5, 0.9999, 304800.0), 45.6, -73.2, -73.5, 0.9999, 304800.0),   # Quebec
    (tm_prj("NAD_1983_10TM_AEP_Forest", -115.0, 0.9992, 500000.0), 53.5, -113.5, -115.0, 0.9992, 500000.0),
])
def test_transverse_mercator_prj_round_trips_through_an_independent_forward(prj, lat, lon, lon0, k0, fe):
    x, y = snyder_tm(lat, lon, lon0, k0, fe)
    got_lon, got_lat = parse_prj(prj).to_lonlat([x], [y])
    assert got_lat[0] == pytest.approx(lat, abs=2e-7)       # 2 cm
    assert got_lon[0] == pytest.approx(lon, abs=3e-7)


def test_geographic_prj_passes_degrees_through():
    from agri_edge.prescription.shapefile import WGS84_PRJ

    for prj in (WGS84_PRJ, GEOGCS_NAD83):
        lon, lat = parse_prj(prj).to_lonlat([-104.6], [50.45])
        assert (lon[0], lat[0]) == (pytest.approx(-104.6), pytest.approx(50.45))


def test_projection_units_other_than_metres_are_scaled():
    ft = 0.3048006096012192
    x, y = snyder_tm(49.9, -97.1, -99.0)
    prj = tm_prj(fe=500000.0 / ft, unit=f'UNIT["Foot_US",{ft}]')
    lon, lat = parse_prj(prj).to_lonlat([x / ft], [y / ft])
    assert (lon[0], lat[0]) == (pytest.approx(-97.1, abs=3e-7), pytest.approx(49.9, abs=2e-7))


def test_quebec_lambert_origin_maps_to_its_own_origin():
    prj = (f'PROJCS["NAD_1983_Quebec_Lambert",{GEOGCS_NAD83},PROJECTION["Lambert_Conformal_Conic"],'
           'PARAMETER["False_Easting",0.0],PARAMETER["False_Northing",0.0],PARAMETER["Central_Meridian",-68.5],'
           'PARAMETER["Standard_Parallel_1",46.0],PARAMETER["Standard_Parallel_2",60.0],'
           'PARAMETER["Latitude_Of_Origin",44.0],UNIT["Meter",1.0]]')
    lon, lat = parse_prj(prj).to_lonlat([0.0], [0.0])
    assert (lon[0], lat[0]) == (pytest.approx(-68.5), pytest.approx(44.0, abs=1e-9))


def test_web_mercator_prj_as_esri_writes_it():
    from agri_edge.prescription.shapefile import WGS84_PRJ

    prj = (f'PROJCS["WGS_1984_Web_Mercator_Auxiliary_Sphere",{WGS84_PRJ},'
           'PROJECTION["Mercator_Auxiliary_Sphere"],PARAMETER["False_Easting",0.0],'
           'PARAMETER["False_Northing",0.0],PARAMETER["Central_Meridian",0.0],'
           'PARAMETER["Standard_Parallel_1",0.0],PARAMETER["Auxiliary_Sphere_Type",0.0],UNIT["Meter",1.0]]')
    lon, lat = parse_prj(prj).to_lonlat([-11169055.58], [2800000.00])
    assert (lon[0], lat[0]) == (pytest.approx(-100.3333333, abs=2e-7), pytest.approx(24.3817869, abs=2e-7))


@pytest.mark.parametrize("prj", [
    # NAD27 needs a grid shift file; ignoring it would put the field tens of metres off.
    tm_prj("NAD_1927_UTM_Zone_14N", geogcs='GEOGCS["GCS_North_American_1927",DATUM["D_North_American_1927",'
           'SPHEROID["Clarke_1866",6378206.4,294.9786982]],PRIMEM["Greenwich",0.0],UNIT["Degree",0.0174532925199433]]'),
    tm_prj().replace("Transverse_Mercator", "Albers"),
    tm_prj().replace('PRIMEM["Greenwich",0.0]', 'PRIMEM["Paris",2.337]'),
    tm_prj().replace('PARAMETER["Central_Meridian",-99.0],', ""),
    tm_prj().replace('"Central_Meridian",-99.0', '"Central_Meridian",nan'),
    tm_prj().replace("298.257222101", "0.5"),
    "", "not a prj", 'PROJCS["x"', "A[" * 4000, 'GEOGCS["x",DATUM["D_WGS_1984"]]',
])
def test_what_cannot_be_placed_is_refused_not_guessed(prj):
    with pytest.raises(UnsupportedCrs):
        parse_prj(prj)
