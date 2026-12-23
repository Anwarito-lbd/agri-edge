"""Fly the aircraft we designed, in ArduPilot's simulator, and write down what happened.

    python scripts/sitl_airframe.py plan   --out runs/sitl         # Windows or Linux: aircraft + route from our own modules
    python3 scripts/sitl_airframe.py fly   --out runs/sitl --case calm    # Linux / WSL, next to a built arducopter
    python scripts/sitl_airframe.py report --out runs/sitl

`plan` turns `mechanical/airframe_spec.py` into an ArduPilot frame file and `geo.coverage.plan_coverage`
into a survey route. `fly` starts ArduCopter with that frame, uploads the route, and lets it survey until the
20% battery reserve sends it home. `report` measures both flights and writes the file the website shows. Nothing here is typed in twice, so a change to the design changes the flight.

WHAT THIS PROVES, AND WHAT IT CANNOT
------------------------------------
The autopilot is the real one: its estimator, controllers, battery failsafe and return-to-launch all run. So it
can answer whether an aircraft of this mass, size and propeller area holds a line, in wind, and gets home.
It cannot confirm the design's own estimates. Mass, thrust, hover power and drag go IN from `airframe_spec.py`
(nothing has been weighed or put on a thrust stand), so the endurance that comes out is only as good as they are.
The simulated GPS is close to perfect, so the line-keeping is the controller's, not a promise about a real receiver.

SIMULATION ONLY. This script arms and flies, which agri-edge itself never does (AGENTS.md, rules 1-3). It starts
its own simulator and talks to that process on this machine's loopback; it takes no address, so it cannot be
pointed at an aircraft.
"""

from __future__ import annotations

import argparse
import json
import math
import subprocess
import sys
import time
from pathlib import Path

ROOT = Path(__file__).resolve().parents[1]
HOME = (50.4025, -104.1050, 600.0)        # the website's demo site, east of Regina; prairie air is thinner than sea level
FIELD_M = 800.0                           # a quarter section, half a mile on a side
WIND = {"calm": (0.0, 0.0), "wind": (8.0, 1.5)}   # mean m/s, turbulence m/s
RESERVE = 0.20
WEB = ROOT / "apps/web/src/lib/flight-test.json"

PARAMS = {
    "FRAME_CLASS": 1, "FRAME_TYPE": 1,    # quad, X
    "BATT_LOW_VOLT": 0, "BATT_CRT_VOLT": 0, "BATT_FS_LOW_ACT": 2,      # out of reserve: come home
    "RTL_ALT": 3000, "RTL_ALT_M": 30, "FENCE_ENABLE": 0, "AUTO_OPTIONS": 3, "WPNAV_RADIUS": 200,
    "SIM_WIND_DIR": 270,
}


def plan(out: Path) -> None:
    sys.path[:0] = [str(ROOT), str(ROOT / "src")]
    import numpy as np

    from agri_edge.geo.coverage import plan_coverage
    from mechanical.airframe_spec import Airframe, MassBudget

    af, mass = Airframe(), MassBudget()
    perf = af.performance(mass)
    bat = af.battery
    frame = {
        "mass": perf["auw_kg"], "diagonal_size": af.rotors.wheelbase_m, "num_motors": 4,
        "disc_area": af.rotors.disc_area_m2, "hoverThrOut": perf["hover_throttle_fraction"],
        "refVoltage": bat.nominal_v, "refCurrent": perf["hover_power_w"] / bat.nominal_v,
        "maxVoltage": 4.2 * bat.cells, "battCapacityAh": bat.capacity_ah, "refBatRes": 0.015,
        # Drag has not been measured. 25 deg of lean at 15 m/s is typical of an open frame this size.
        "refSpd": 15.0, "refAngle": 25.0, "refAlt": HOME[2], "refTempC": 20, "propExpo": 0.6, "refRotRate": 150,
        "pwmMin": 1000, "pwmMax": 2000, "spin_min": 0.15, "spin_max": 0.95, "slew_max": 0, "mdrag_coef": 0.15,
    }
    edge = 60.0                            # the pilot stands at the road, outside the corner of the field
    boundary = np.array([[edge, edge], [edge + FIELD_M, edge], [edge + FIELD_M, edge + FIELD_M], [edge, edge + FIELD_M]])
    route = plan_coverage(boundary, perf["swath_m"], af.survey_overlap)
    lines = [[list(map(float, line.start)), list(map(float, line.end))] for line in route.lines]
    out.mkdir(parents=True, exist_ok=True)
    (out / "frame.json").write_text(json.dumps(frame, indent=1), encoding="utf-8")
    (out / "plan.json").write_text(json.dumps({
        "agl_m": af.survey_agl_m, "speed_ms": af.survey_speed_ms, "swath_m": perf["swath_m"], "overlap": af.survey_overlap,
        "lines_m": lines, "field_m": boundary.tolist(), "design": perf}), encoding="utf-8")
    print(f"{len(lines)} lines, swath {perf['swath_m']:.1f} m, {perf['auw_kg']:.2f} kg")


def _latlon(x: float, y: float) -> tuple[float, float]:
    return HOME[0] + y / 111_320.0, HOME[1] + x / (111_320.0 * math.cos(math.radians(HOME[0])))


def _upload(link, items) -> bool:
    mav = link.mav
    mav.mission_count_send(1, 1, len(items), 0)
    while True:
        r = link.recv_match(type=["MISSION_REQUEST", "MISSION_REQUEST_INT", "MISSION_ACK"], blocking=True, timeout=20)
        if r is None:
            raise RuntimeError("route upload stalled")
        if r.get_type() == "MISSION_ACK":
            return r.type == 0
        c, p1, p2, p3, lat, lon, alt = items[r.seq]
        mav.mission_item_int_send(1, 1, r.seq, 3, c, 0, 1, p1, p2, p3, 0, int(lat * 1e7), int(lon * 1e7), alt, 0)


def fly(out: Path, case: str, ardupilot: Path, speedup: int) -> None:
    from pymavlink import mavutil

    plan_ = json.loads((out / "plan.json").read_text(encoding="utf-8"))
    frame = json.loads((out / "frame.json").read_text(encoding="utf-8"))
    n = list(WIND).index(case)
    work = Path("/tmp") / f"agri-edge-sitl-{case}"
    work.mkdir(exist_ok=True)
    (work / "frame.json").write_text(json.dumps(frame))
    wind, turbulence = WIND[case]
    params = PARAMS | {"BATT_CAPACITY": frame["battCapacityAh"] * 1000, "BATT_LOW_MAH": frame["battCapacityAh"] * 1000 * RESERVE,
                       "MOT_THST_HOVER": frame["hoverThrOut"], "SIM_WIND_SPD": wind, "SIM_WIND_TURB": turbulence}
    (work / "ours.parm").write_text("".join(f"{k} {v}\n" for k, v in params.items()))
    sim = subprocess.Popen(
        [str(ardupilot / "build/sitl/bin/arducopter"), "--model", "X:frame.json", "--speedup", str(speedup), "-w", f"-I{n}",
         "--home", ",".join(map(str, (*HOME, 0))),
         "--defaults", f"{ardupilot}/Tools/autotest/default_params/copter.parm,{work}/ours.parm"],
        cwd=work, stdout=(work / "sim.log").open("w"), stderr=subprocess.STDOUT)
    try:
        time.sleep(2)
        link = mavutil.mavlink_connection(f"tcp:127.0.0.1:{5760 + 10 * n}", source_system=255)
        link.wait_heartbeat(timeout=30)
        mav, m = link.mav, mavutil.mavlink
        for msg, hz in ((108, 5), (30, 5), (74, 2), (147, 1), (42, 2)):
            mav.command_long_send(1, 1, m.MAV_CMD_SET_MESSAGE_INTERVAL, 0, msg, 1e6 / hz, 0, 0, 0, 0, 0)

        items = [(m.MAV_CMD_NAV_WAYPOINT, 0, 0, 0, *HOME[:2], 0), (m.MAV_CMD_NAV_TAKEOFF, 0, 0, 0, 0, 0, plan_["agl_m"]),
                 (m.MAV_CMD_DO_CHANGE_SPEED, 1, plan_["speed_ms"], -1, 0, 0, 0)]
        for a, b in plan_["lines_m"]:
            items += [(m.MAV_CMD_NAV_WAYPOINT, 0, 0, 0, *_latlon(*p), plan_["agl_m"]) for p in (a, b)]
        items.append((m.MAV_CMD_NAV_RETURN_TO_LAUNCH, 0, 0, 0, 0, 0, 0))
        for _ in range(20):          # refused with "no space" until its storage is ready, seconds after boot
            if _upload(link, items):
                break
            time.sleep(1)
        else:
            raise RuntimeError("the autopilot would not take the route")

        armed, t0 = False, time.time()
        while not armed:                   # the autopilot's own pre-arm checks decide when
            if time.time() - t0 > 120:
                raise RuntimeError("never became ready to arm")
            link.set_mode("AUTO")
            mav.command_long_send(1, 1, m.MAV_CMD_COMPONENT_ARM_DISARM, 0, 1, 0, 0, 0, 0, 0, 0)
            until = time.time() + 1
            while time.time() < until:
                h = link.recv_match(type="HEARTBEAT", blocking=True, timeout=1)
                armed = armed or bool(h and h.get_srcComponent() == 1 and h.base_mode & 128)
        print(case, "armed", flush=True)
        mav.command_long_send(1, 1, m.MAV_CMD_MISSION_START, 0, 0, 0, 0, 0, 0, 0, 0)

        track, texts, now = [], [], {"att": None, "bat": None, "seq": 0, "mode": "AUTO"}
        while True:
            r = link.recv_match(blocking=True, timeout=30)
            if r is None:
                raise RuntimeError("simulator went quiet")
            kind = r.get_type()
            if kind == "ATTITUDE":
                now["att"] = (math.degrees(r.roll), math.degrees(r.pitch))
            elif kind == "BATTERY_STATUS":
                now["bat"] = (r.current_consumed / 1000, r.voltages[0] / 1000, r.current_battery / 100)
            elif kind == "MISSION_CURRENT":
                now["seq"] = r.seq
            elif kind == "STATUSTEXT":
                texts.append(r.text)
            elif kind == "HEARTBEAT" and r.get_srcComponent() == 1:
                now["mode"] = link.flightmode
                mav.heartbeat_send(m.MAV_TYPE_GCS, m.MAV_AUTOPILOT_INVALID, 0, 0, 0)
                if track and not r.base_mode & 128:
                    break
            elif kind == "SIM_STATE" and now["att"] and now["bat"]:
                # Where the simulated aircraft really is, not where its autopilot believes it is.
                east = (r.lon_int / 1e7 - HOME[1]) * 111_320.0 * math.cos(math.radians(HOME[0]))
                north, up = (r.lat_int / 1e7 - HOME[0]) * 111_320.0, r.alt - HOME[2]
                clock = getattr(link.messages.get("ATTITUDE"), "time_boot_ms", 0) / 1000
                if track and int(clock / 60) != int(track[-1][0] / 60):
                    print(case, f"{clock / 60:.0f} min, {up:.0f} m up, item {now['seq']}, {now['bat'][0]:.1f} Ah used", flush=True)
                track.append([clock, east, north, up, math.hypot(r.vn, r.ve), *now["att"], *now["bat"], now["seq"], now["mode"]])
        (out / f"{case}.json").write_text(json.dumps({"track": track, "texts": texts}), encoding="utf-8")
        print(case, "landed after", round((track[-1][0] - track[0][0]) / 60, 1), "min")
    finally:
        sim.terminate()


def measure(plan_: dict, log: dict) -> dict:
    """What the flight showed, from the simulator's true track. Pure, so it can be tested."""
    lines, agl = plan_["lines_m"], plan_["agl_m"]
    track = log["track"]
    off, height, lean, speed, energy, done = [], [], [], [], [], 0.0
    for _, x, y, z, v, roll, pitch, _ah, volt, amp, seq, mode in track:
        # Item 0 is home, 1 take-off, 2 speed; then each line's start and end.
        k, along = divmod(seq - 3, 2)
        if mode != "AUTO" or not along or not 0 <= k < len(lines):
            continue
        (ax, ay), (bx, by) = lines[k]
        length = math.hypot(bx - ax, by - ay)
        ux, uy = (bx - ax) / length, (by - ay) / length
        s = (x - ax) * ux + (y - ay) * uy
        done = max(done, sum(math.dist(*done_line) for done_line in lines[:k]) + min(max(s, 0), length))
        if 40 < s < length - 40:           # settled on the line, clear of the turns
            off.append(abs((x - ax) * uy - (y - ay) * ux))
            height.append(abs(z - agl))
            lean.append(math.hypot(roll, pitch))
            speed.append(v)
            energy.append(volt * amp)

    def p95(values):
        return sorted(values)[int(0.95 * (len(values) - 1))]
    home = track[-1]
    return {
        "minutes": (track[-1][0] - next(r[0] for r in track if r[3] > 1)) / 60,
        "area_ha": done * plan_["swath_m"] * (1 - plan_["overlap"]) / 1e4,
        "off_line_p95_m": p95(off), "height_error_p95_m": p95(height), "lean_p95_deg": p95(lean),
        "speed_mean_ms": sum(speed) / len(speed), "power_mean_w": sum(energy) / len(energy),
        "battery_left": 1 - home[7] / plan_["battery_ah"], "landed_from_home_m": math.hypot(home[1], home[2]),
        "came_home_on_reserve": any("attery" in t for t in log["texts"]),
        "crashed": any("rash" in t for t in log["texts"]),
    }


def _simplify(points: list, tolerance_m: float) -> list:
    """Douglas-Peucker: the fewest points that stay within the tolerance."""
    if len(points) < 3:
        return points
    (ax, ay), (bx, by) = points[0], points[-1]
    length = math.hypot(bx - ax, by - ay)

    def off(p):
        if length == 0:
            return math.dist(p, points[0])
        return abs((p[0] - ax) * (by - ay) - (p[1] - ay) * (bx - ax)) / length
    far = max(range(1, len(points) - 1), key=lambda i: off(points[i]))
    if off(points[far]) <= tolerance_m:
        return [points[0], points[-1]]
    return _simplify(points[: far + 1], tolerance_m)[:-1] + _simplify(points[far:], tolerance_m)


def report(out: Path) -> dict:
    plan_ = json.loads((out / "plan.json").read_text(encoding="utf-8"))
    plan_["battery_ah"] = json.loads((out / "frame.json").read_text(encoding="utf-8"))["battCapacityAh"]
    cases = {c: measure(plan_, json.loads((out / f"{c}.json").read_text(encoding="utf-8"))) for c in WIND if (out / f"{c}.json").exists()}
    result = {"simulated": True, "design": {k: plan_["design"][k] for k in ("endurance_min", "ha_per_battery", "hover_power_w", "auw_kg")},
              "wind_ms": {c: WIND[c][0] for c in cases}, "flights": cases}
    (out / "summary.json").write_text(json.dumps(result, indent=1) + "\n", encoding="utf-8")
    print(json.dumps(result, indent=1))
    # The website draws the same flights: metres from take-off, east then north.
    paths = {}
    for c in cases:
        track = json.loads((out / f"{c}.json").read_text(encoding="utf-8"))["track"]
        legs = {"survey": [r for r in track if r[11] == "AUTO"], "home": [r for r in track if r[11] != "AUTO"]}
        paths[c] = {k: [[round(x, 1), round(y, 1)] for x, y in _simplify([(r[1], r[2]) for r in leg[::10]], 0.5)] for k, leg in legs.items()}
    WEB.write_text(json.dumps({**result, "field_m": plan_["field_m"], "paths": paths}) + "\n", encoding="utf-8", newline="\n")
    return result


def main() -> None:
    ap = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    ap.add_argument("step", choices=("plan", "fly", "report"))
    ap.add_argument("--out", type=Path, default=ROOT / "runs/sitl")
    ap.add_argument("--case", choices=list(WIND), default="calm")
    ap.add_argument("--ardupilot", type=Path, default=Path.home() / "ardupilot")
    ap.add_argument("--speedup", type=int, default=12)
    a = ap.parse_args()
    if a.step == "plan":
        plan(a.out)
    elif a.step == "fly":
        fly(a.out, a.case, a.ardupilot, a.speedup)
    else:
        report(a.out)


if __name__ == "__main__":
    main()
