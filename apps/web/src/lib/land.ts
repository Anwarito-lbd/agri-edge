/**
 * Finding land in Canada, and how high it is.
 *
 * Place names and heights come from Natural Resources Canada (Open Government Licence – Canada).
 * Prairie land descriptions ("NW-12-32-28-W4") are worked out here: the federal search does not
 * understand them, and the grid is regular enough to land within a few hundred metres.
 */
import { LAND_ORIGINS } from "./basemap";
import { quarterAround, toLatLng, toLocal, type LatLng, type XY } from "./planner";

const MILE = 1609.344;
const ROAD = 20.1168; // a road allowance, 66 ft
const M_PER_DEG = 111_320;
/** Townships run six miles plus three road allowances north to south, counted from the 49th parallel. */
const TOWNSHIP_DEG = (6 * MILE + 3 * ROAD) / 111_250;
/** First meridian (Principal), then the second to sixth. */
const MERIDIANS = [-97.4579, -102, -106, -110, -114, -118];

export type Land = { centre: LatLng; ring: LatLng[] };

/** Read "NW-12-32-28-W4", "ne 5 40 3 w5m" or, without a quarter, "12-32-28-W4". Null if it is not one. */
export function readLand(text: string): Land | null {
  const m = text.trim().toUpperCase().match(/^(?:(N|S)(E|W)?\.?[\s,-]*)?(\d{1,2})[\s,-]+(\d{1,3})[\s,-]+(\d{1,2})[\s,-]*W(?:EST)?[\s-]*(?:OF\s*)?([1-6])(?:ST|ND|RD|TH)?M?$/);
  if (!m || (m[1] && !m[2])) return null;
  const [section, township, range, meridian] = m.slice(3).map(Number);
  if (section < 1 || section > 36 || township < 1 || township > 126 || range < 1 || range > 34) return null;

  // Sections run 1 to 6 westward along the south row, then back eastward, and so on up.
  const row = Math.floor((section - 1) / 6);
  const along = (section - 1) % 6;
  const west = row % 2 ? 5 - along : along;
  const north = m[1] ? (m[1] === "N" ? 0.75 : 0.25) : 0.5;
  const left = m[2] ? (m[2] === "W" ? 0.75 : 0.25) : 0.5;

  const lat = 49 + (township - 1 + (row + north) / 6) * TOWNSHIP_DEG;
  // Ranges are measured along the nearest base line, one every four townships.
  const base = 49 + Math.round((township - 0.5) / 4) * 4 * TOWNSHIP_DEG;
  const rangeDeg = (6 * MILE + 6 * ROAD) / (M_PER_DEG * Math.cos((base * Math.PI) / 180));
  const lng = MERIDIANS[meridian - 1] - (range - 1 + (west + left) / 6) * rangeDeg;
  const centre: LatLng = [lat, lng];
  const quarter = quarterAround(centre);
  if (m[1]) return { centre, ring: quarter };
  return { centre, ring: quarter.map((p) => { const [x, y] = toLocal(p, centre); return toLatLng([x * 2, y * 2], centre); }) };
}

export type Place = { name: string; where: string; centre: LatLng };

export async function findPlaces(text: string, lang: "en" | "fr", signal?: AbortSignal): Promise<Place[]> {
  const q = new URLSearchParams({ q: text, lang, keys: "geonames" });
  const res = await fetch(`${LAND_ORIGINS[0]}/?${q}`, { signal });
  if (!res.ok) throw new Error(`HTTP ${res.status}`);
  const rows = (await res.json()) as { name?: unknown; province?: unknown; category?: unknown; lat?: unknown; lng?: unknown }[];
  return rows
    .filter((r) => typeof r.name === "string" && Number.isFinite(r.lat) && Number.isFinite(r.lng))
    .slice(0, 6)
    .map((r) => ({
      name: r.name as string,
      where: [r.category, r.province].filter((s) => typeof s === "string" && s).join(", "),
      centre: [r.lat as number, r.lng as number],
    }));
}

/** Ground heights in metres on an even grid, south row first, west to east. */
export type Heights = { n: number; half: number; z: number[] };

/** Asked for more than this at once, the service starts leaving answers empty. */
const AT_ONCE = 8;

/** Heights for a square `half` metres each way from `origin`, one request per row. */
export async function fetchHeights(origin: LatLng, half: number, signal?: AbortSignal, n = 17): Promise<Heights> {
  const step = (2 * half) / (n - 1);
  const ask = async (j: number): Promise<number[]> => {
    const row = Array.from({ length: n }, (_, i) => {
      const [lat, lng] = toLatLng([-half + i * step, -half + j * step], origin);
      return `${lng.toFixed(5)} ${lat.toFixed(5)}`;
    });
    const q = new URLSearchParams({ path: `LINESTRING(${row.join(",")})`, steps: "2" });
    const res = await fetch(`${LAND_ORIGINS[1]}/services/elevation/cdem/profile?${q}`, { signal });
    if (!res.ok) throw new Error(`HTTP ${res.status}`);
    const got = ((await res.json()) as { altitude: number | null; vertex: boolean }[]).filter((p) => p.vertex);
    if (got.length !== n || !got.every((p) => Number.isFinite(p.altitude))) throw new Error("no heights here");
    return got.map((p) => p.altitude as number);
  };
  const rows: number[][] = [];
  let next = 0;
  await Promise.all(Array.from({ length: Math.min(AT_ONCE, n) }, async () => {
    while (next < n) {
      const j = next++;
      // Every row is needed, so one dropped or empty answer would lose the lot: ask that row once more.
      rows[j] = await ask(j).catch((e) => {
        if (signal?.aborted) throw e;
        return ask(j);
      });
    }
  }));
  return { n, half, z: rows.flat() };
}

const known = new Map<string, Heights>();

/** The same, remembering the last few places: tilting the map again or changing the flying height asks for nothing. */
export async function heightsAround(origin: LatLng, half: number, signal?: AbortSignal): Promise<Heights> {
  const key = [...origin, half].join();
  const heights = known.get(key) ?? (await fetchHeights(origin, half, signal));
  known.delete(key);
  known.set(key, heights);
  if (known.size > 6) known.delete(known.keys().next().value!);
  return heights;
}

export function heightAt({ n, half, z }: Heights, [x, y]: XY): number {
  const u = Math.max(0, Math.min(n - 1.0001, ((x + half) / (2 * half)) * (n - 1)));
  const v = Math.max(0, Math.min(n - 1.0001, ((y + half) / (2 * half)) * (n - 1)));
  const [i, j] = [Math.floor(u), Math.floor(v)];
  const [a, b] = [u - i, v - j];
  return (1 - b) * ((1 - a) * z[j * n + i] + a * z[j * n + i + 1]) + b * ((1 - a) * z[(j + 1) * n + i] + a * z[(j + 1) * n + i + 1]);
}

/**
 * One 256-pixel map tile of these heights, in the "terrarium" coding that map libraries read. Heights count
 * from the lowest point of the grid; past its edge the ground carries on level.
 */
export function groundTile(heights: Heights, origin: LatLng, z: number, x: number, y: number): Uint8ClampedArray<ArrayBuffer> {
  const { n, half, z: h } = heights;
  const out = new Uint8ClampedArray(256 * 256 * 4);
  const low = Math.min(...h);
  const across = 256 * 2 ** z;
  const cell = (m: number) => Math.max(0, Math.min(n - 1.0001, ((m + half) / (2 * half)) * (n - 1)));
  // Each column has one longitude and each row one latitude, so most of the work is done once a line, not once a pixel.
  const cols = Array.from({ length: 256 }, (_, i) => cell(toLocal([origin[0], ((x * 256 + i + 0.5) / across) * 360 - 180], origin)[0]));
  for (let j = 0, k = 0; j < 256; j++) {
    const lat = (Math.atan(Math.sinh(Math.PI * (1 - (2 * (y * 256 + j + 0.5)) / across))) * 180) / Math.PI;
    const v = cell(toLocal([lat, origin[1]], origin)[1]);
    const south = Math.floor(v) * n;
    const b = v % 1;
    for (let i = 0; i < 256; i++, k += 4) {
      const at = Math.floor(cols[i]);
      const a = cols[i] % 1;
      const s = south + at;
      const up = (1 - b) * ((1 - a) * h[s] + a * h[s + 1]) + b * ((1 - a) * h[s + n] + a * h[s + n + 1]) - low + 32768;
      out[k] = up >> 8;
      out[k + 1] = up & 255;
      out[k + 2] = Math.floor((up % 1) * 256);
      out[k + 3] = 255;
    }
  }
  return out;
}
