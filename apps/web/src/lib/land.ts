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

/** Heights for a square `half` metres each way from `origin`, one request per row. */
export async function fetchHeights(origin: LatLng, half: number, signal?: AbortSignal, n = 17): Promise<Heights> {
  const step = (2 * half) / (n - 1);
  const rows = await Promise.all(Array.from({ length: n }, async (_, j) => {
    const row = Array.from({ length: n }, (_, i) => {
      const [lat, lng] = toLatLng([-half + i * step, -half + j * step], origin);
      return `${lng.toFixed(5)} ${lat.toFixed(5)}`;
    });
    const q = new URLSearchParams({ path: `LINESTRING(${row.join(",")})`, steps: "2" });
    const ask = () => fetch(`${LAND_ORIGINS[1]}/services/elevation/cdem/profile?${q}`, { signal });
    // Every row is needed, so one dropped answer would lose the lot: ask that row once more.
    let res = await ask().catch(() => null);
    if (!res?.ok) res = await ask();
    if (!res.ok) throw new Error(`HTTP ${res.status}`);
    const got = ((await res.json()) as { altitude: number | null; vertex: boolean }[]).filter((p) => p.vertex);
    if (got.length !== n || !got.every((p) => Number.isFinite(p.altitude))) throw new Error("no heights here");
    return got.map((p) => p.altitude as number);
  }));
  return { n, half, z: rows.flat() };
}

export function heightAt({ n, half, z }: Heights, [x, y]: XY): number {
  const u = Math.max(0, Math.min(n - 1.0001, ((x + half) / (2 * half)) * (n - 1)));
  const v = Math.max(0, Math.min(n - 1.0001, ((y + half) / (2 * half)) * (n - 1)));
  const [i, j] = [Math.floor(u), Math.floor(v)];
  const [a, b] = [u - i, v - j];
  return (1 - b) * ((1 - a) * z[j * n + i] + a * z[j * n + i + 1]) + b * ((1 - a) * z[(j + 1) * n + i] + a * z[(j + 1) * n + i + 1]);
}
