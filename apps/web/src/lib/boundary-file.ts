/**
 * Reading a field boundary from a grower's file.
 *
 * The file goes to the ops API, which does all the parsing and checking
 * (agri_edge/ops/boundary_import.py) and answers with the outlines it found.
 * It travels as base64 inside JSON, not multipart: the proxy and the ops API
 * both accept writes only as JSON, which is what stops cross-site form posts.
 */

import type { Key, Lang } from "@/lib/i18n";
import { opsPost, type OpsBannerFields } from "@/lib/ops-api";
import type { FieldProfile } from "@/lib/ops-types";

/** Same as MAX_FILE_BYTES in the ops API; tests/boundary-file.test.ts compares them. */
export const MAX_FILE_BYTES = 3_000_000;
export const ACCEPTED_FILES = ".kml,.zip,.geojson,.json";

export type BoundaryOutline = {
  name: string | null;
  boundary: NonNullable<FieldProfile["boundary"]>;
  area_ha: number;
  lat: number;
  lon: number;
};

export type BoundaryFileResult = {
  format: "kml" | "shapefile" | "geojson";
  /** The shapefile's own coordinate system, already converted to WGS84. */
  crs: string | null;
  warnings: string[];
  boundaries: BoundaryOutline[];
  skipped: { name: string | null; code: string }[];
};

/** Refusal codes (ERROR_CODES in the ops API) and the text shown for each. */
export const BOUNDARY_ERROR_KEYS = {
  unsupported_type: "fields.err.type",
  file_too_large: "fields.err.tooLarge",
  zip_too_big: "fields.err.zipTooBig",
  unsafe_zip: "fields.err.unsafeZip",
  no_shapefile: "fields.err.noShapefile",
  bad_file: "fields.err.damaged",
  xml_entities: "fields.err.doctype",
  unsupported_crs: "fields.err.crs",
  missing_prj: "fields.err.missingPrj",
  no_polygon: "fields.err.noPolygon",
  too_complex: "fields.err.tooComplex",
  too_few_points: "fields.err.tooFewPoints",
  out_of_range: "fields.err.outOfRange",
  self_intersection: "fields.err.crosses",
  area_too_small: "fields.err.tooSmall",
  area_too_large: "fields.err.tooLargeArea",
  demo_read_only: "fields.err.demo",
} as const satisfies Record<string, Key>;

export function boundaryErrorKey(code: string | undefined): Key | undefined {
  return code !== undefined && Object.hasOwn(BOUNDARY_ERROR_KEYS, code)
    ? BOUNDARY_ERROR_KEYS[code as keyof typeof BOUNDARY_ERROR_KEYS]
    : undefined;
}

export type BoundaryFailure = {
  ok: false;
  /** Translated text for a known refusal; otherwise show `error` as sent. */
  key: Key | undefined;
  error: string;
  forbidden?: boolean;
};

async function toBase64(file: Blob): Promise<string> {
  const bytes = new Uint8Array(await file.arrayBuffer());
  let binary = "";
  // In chunks: String.fromCharCode takes its input as call arguments.
  for (let i = 0; i < bytes.length; i += 0x8000) {
    binary += String.fromCharCode(...bytes.subarray(i, i + 0x8000));
  }
  return btoa(binary);
}

export async function readBoundaryFile(
  file: File,
): Promise<{ ok: true; data: BoundaryFileResult } | BoundaryFailure> {
  if (file.size > MAX_FILE_BYTES) {
    return { ok: false, key: BOUNDARY_ERROR_KEYS.file_too_large, error: "file_too_large" };
  }
  let content: string;
  try {
    content = await toBase64(file);
  } catch {
    // Moved or deleted since it was picked, or a cloud file that is not downloaded.
    return { ok: false, key: BOUNDARY_ERROR_KEYS.bad_file, error: "bad_file" };
  }
  const res = await opsPost<BoundaryFileResult & OpsBannerFields & { code?: string }>("fields/boundary-file", {
    filename: file.name,
    content_base64: content,
  });
  if (res.ok) return { ok: true, data: res.data };
  return {
    ok: false,
    key: boundaryErrorKey(res.data?.code ?? res.data?.error),
    error: res.error,
    forbidden: res.forbidden,
  };
}

const ACRES_PER_HA = 2.4710538;

export function formatArea(ha: number, lang: Lang): { ha: string; ac: string } {
  const format = (n: number) =>
    new Intl.NumberFormat(lang === "fr" ? "fr-CA" : "en-CA", { maximumFractionDigits: n < 1 ? 2 : 1 }).format(n);
  return { ha: format(ha), ac: format(ha * ACRES_PER_HA) };
}
