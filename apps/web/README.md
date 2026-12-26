# Arpent website

Arpent is the product name. The code repository and the Python package are still called `agri-edge`.

Web product showcase, Operations Station UI, and read-only companion telemetry shell for **Arpent** — a Canadian under-25 kg agricultural RPAS companion computer prototype (Raspberry Pi 5 + Hailo AI HAT + Pixhawk/Cube).

> **Honesty & Safety by Construction:** When `OPS_API_URL` is unset, `/ops` and `/app` run in a clearly labeled **DEMO / SIMULATED** mode using deterministic synthetic data (`src/lib/ops-demo.ts`, `src/lib/ops-scenario.ts`, `src/lib/mock-pi/state.ts`). No route in this application can arm, disarm, or command an aircraft — the companion boundary is strictly **read-only MAVLink**, and the proxy allowlist in `src/lib/ops-proxy-policy.ts` blocks vehicle-action paths at the edge.

For the full route table, environment variable reference, authentication model, and offline service worker details, see [docs/README_DETAILED.md](docs/README_DETAILED.md). For the engineering narrative behind the safety and UX decisions, see [docs/CASE_STUDY.md](docs/CASE_STUDY.md).

---

## Architecture

```mermaid
flowchart LR
  Browser["Browser (Next.js App Router + React 19)"]
  Marketing["Public & Proof Pages (/, /how-it-works, /hardware, /plan, /proof)"]
  OpsUI["Operations Station (/ops/map, /ops/live, /ops/prescriptions)"]
  DashUI["Phone page (/app)"]
  Proxy["Fail-Closed Ops Proxy (/api/ops/[...path])"]
  MockPi["Mock-Pi SSE & GeoJSON (/api/v1/stream, /status, /detections.geojson)"]
  Demo["Deterministic Demo Data (src/lib/ops-demo.ts & ops-scenario.ts)"]
  OpsAPI["Python Ops API (OPS_API_URL, optional)"]

  Browser --> Marketing
  Browser --> OpsUI
  Browser --> DashUI
  OpsUI --> Proxy
  DashUI --> MockPi
  Proxy -->|"OPS_API_URL set & reachable"| OpsAPI
  Proxy -->|"OPS_API_URL unset or fallback"| Demo
```

---

## Drone & Map Demo Walkthrough

All screenshots below were captured from a live local production server (`next start`) using headless Chromium with `OPS_API_URL` unset (deterministic demo mode).

### 1. Home (`/`)

The homepage opens with a film that moves with the scroll bar: Blender renders of the aircraft design (`mechanical/blender_film.py`), not footage, and the page says so. Lower down, `src/components/three/DroneStage.tsx` opens the 3D design model as the reader scrolls; two pictures from `mechanical/blender_open.py` stand in until it loads, and stay when there is no WebGL or the reader asked for less motion or less data. `mechanical/pack_film.py` turns the rendered frames into `public/film/` and `src/lib/film.json`; `src/lib/frames.ts` plays them. Those readers also get a few stills instead of the film. English and French throughout.

![Arpent home page](docs/images/home-hero.png)

### 2. Operations Map & Synthetic Survey Replay (`/ops/map?t=450`)

Built with **React-Leaflet** (`src/components/ops/OpsMap.tsx`) and a deterministic 15-minute scenario clock (`src/lib/ops-scenario.ts`, `src/components/ops/OpsScrubber.tsx`). Scrubbing `t+00:00` to `t+15:00` moves the simulated aircraft along the first passes of the flight the field planner draws for that field, reveals each demo weed as the aircraft passes it, and toggles the field, satellite and prescription layers. The demo outlines are traced over real farmland in Saskatchewan (EOX Sentinel-2 cloudless 2016, CC BY 4.0); everything said about them is made up. The map can switch to the 2024 federal crop inventory or OpenStreetMap roads. When those servers are unavailable, `BasemapTiles.tsx` degrades gracefully with an explicit notice while keeping vector overlays legible.

![Operations map replay at t+07:30](docs/images/ops-map-replay.png)

### 3. Field planner (`/plan`)

Anyone can find their land in Canada by town or by prairie land location (`NW-12-32-28-W4`), outline a field, and see the passes, flying time, batteries, photos and the smallest weed the camera could find at that height. A 3D view flies the plan over the real ground. The line maths (`src/lib/planner.ts`) is a port of `src/agri_edge/geo/coverage.py`, and a shared fixture (`scripts/planner_fixture.py`) keeps the two in agreement. Place names and ground heights come from Natural Resources Canada (`src/lib/land.ts`). The outline stays in the browser. The page plans and draws; it sends nothing to an aircraft and does not check airspace.

![The field planner in 3D](docs/images/field-planner.png)

### 4. Live Telemetry Trace & Event Log (`/ops/live?t=450`)

Renders synchronized altitude (`m`), groundspeed (`m/s`), heading (`deg`), battery (`%`), and GNSS satellite KPIs alongside an SVG telemetry trace and a read-only scripted event log (`t+00:00` through `t+12:00`), plus device health and open alerts.

![Operations live telemetry and event log](docs/images/ops-live-telemetry.png)

### 5. Phone page (`/app`)

Connects via Server-Sent Events (`EventSource` to `/api/v1/stream`) for ~2-second updates of heartbeat, GNSS RTK/float+ status, wind-gated GO/NO-GO advisory, GeoJSON detections, and ack-only alert handling (`POST /api/v1/alerts/[id]/ack`).

![Companion app mock-Pi SSE feed](docs/images/companion-app.png)

### 6. Evidence (`/proof`)

What has been shown and what has not: the simulated ArduCopter flight of this aircraft design (`scripts/sitl_airframe.py` writes `src/lib/flight-test.json`), detector outputs on public photos (which weed AP@.50 **0.634**, weed or not **0.749**, on potted weeds and ground kept out of training), and the engineering charts.

![Simulated flight on the Evidence page](docs/images/proof-gallery.png)

---

## Verified Tech Stack

Exact dependencies and tooling from `package.json`:

| Category | Packages |
|---|---|
| Framework & Runtime | `next` (`16.5.3`), `react` (`19.2.8`), `react-dom` (`19.2.8`) |
| 3D | `three` (`^0.188.0`, MIT) |
| Mapping & Geospatial | `leaflet` (`^1.9.4`), `react-leaflet` (`^5.0.0`), `@types/leaflet` (`^1.9.22`) |
| Styling & Design Tokens | `tailwindcss` (`^4`), `@tailwindcss/postcss` (`^4`), `src/styles/tokens.css` & `tokens.json` |
| Language & Types | `typescript` (`^5`), `@types/node` (`^20`), `@types/react` (`^19`), `@types/react-dom` (`^19`) |
| Testing & Linting | `vitest` (`^3.2.7`), `eslint` (`^9`), `eslint-config-next` (`16.5.3`) |

---

## Local Setup & Verification

```bash
# 1. Install dependencies
npm install

# 2. Run development server (starts in DEMO mode if OPS_API_URL is unset)
npm run dev

# 3. Run typecheck, linter, and unit tests
npm run typecheck
npm run lint
npm test

# 4. Production build & start
npm run build
npm start
```

To connect the Ops Station UI to a local Python `agri-edge` Ops API instead of demo mode:

```bash
export OPS_API_URL=http://127.0.0.1:8765
npm run dev
```

---

## Documentation

- [docs/CASE_STUDY.md](docs/CASE_STUDY.md) — Engineering case study on fail-closed proxy design, deterministic simulation, and honest prototyping.
- [docs/README_DETAILED.md](docs/README_DETAILED.md) — Complete route table, environment variables, session cookie model, and design system notes.
