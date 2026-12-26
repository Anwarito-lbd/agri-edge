/**
 * Adding a field boundary from a file. The parsing and every safety check are
 * in the ops API (agri_edge/ops/boundary_import.py, tests/test_boundary_import.py);
 * here: the request the page sends, what it says when a file is refused, and
 * that the two sides agree on the refusal codes and the size limit.
 */

import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";

import { NextRequest } from "next/server";
import { afterEach, describe, expect, it, vi } from "vitest";

import { POST as opsPost } from "@/app/api/ops/[...path]/route";
import {
  BOUNDARY_ERROR_KEYS,
  boundaryErrorKey,
  formatArea,
  MAX_FILE_BYTES,
  readBoundaryFile,
  type BoundaryFileResult,
} from "@/lib/boundary-file";
import { en, fr } from "@/lib/i18n";
import { checkProxy, checkWriteRequest, MAX_WRITE_BYTES } from "@/lib/ops-proxy-policy";

const python = readFileSync(
  fileURLToPath(new URL("../../../src/agri_edge/ops/boundary_import.py", import.meta.url)),
  "utf8",
);
const none = {} as unknown as NodeJS.ProcessEnv;

describe("the page and the ops API agree", () => {
  it("on every refusal code, each with its own English and French text", () => {
    const block = python.match(/^ERROR_CODES = \{([\s\S]*?)^\}/m)?.[1] ?? "";
    const upstream = [...block.matchAll(/^ {4}"(\w+)":/gm)].map((m) => m[1]);
    expect(upstream.length).toBeGreaterThan(10);
    expect(Object.keys(BOUNDARY_ERROR_KEYS).filter((c) => c !== "demo_read_only").sort()).toEqual(upstream.sort());
    for (const key of Object.values(BOUNDARY_ERROR_KEYS)) {
      expect(en[key], key).toBeTruthy();
      expect(fr[key], key).not.toBe(en[key]);
    }
  });

  it("on the size limit, and the proxy lets a file of that size through once encoded", () => {
    const upstream = Number(python.match(/^MAX_FILE_BYTES = ([\d_]+)/m)?.[1].replaceAll("_", ""));
    expect(MAX_FILE_BYTES).toBe(upstream);
    expect(MAX_WRITE_BYTES).toBeGreaterThan(Math.ceil(MAX_FILE_BYTES / 3) * 4 + 1000);
  });

  it("an unknown code has no key, so the page falls back to the server's message", () => {
    expect(boundaryErrorKey("something_new")).toBeUndefined();
    expect(boundaryErrorKey(undefined)).toBeUndefined();
    expect(boundaryErrorKey("toString")).toBeUndefined();
  });
});

describe("the proxy", () => {
  const path = ["fields", "boundary-file"];

  it("forwards the upload under the same rule as saving a field", () => {
    expect(checkProxy(path, "POST", none, { hasSession: true }).allowed).toBe(true);
    const v = checkProxy(path, "POST", none, {});
    expect(v.allowed).toBe(false);
    if (!v.allowed) expect(v.error).toBe("writes_disabled");
  });

  it("refuses an oversized body before reading it", () => {
    const headers = (n: number) => new Headers({ "content-type": "application/json", "content-length": String(n) });
    const v = checkWriteRequest("POST", headers(MAX_WRITE_BYTES + 1), "http://localhost/api/ops/fields/boundary-file");
    expect(v.allowed).toBe(false);
    if (!v.allowed) expect([v.status, v.error]).toEqual([413, "file_too_large"]);
    expect(checkWriteRequest("POST", headers(MAX_WRITE_BYTES), "http://localhost/x").allowed).toBe(true);
  });

  it("says demo mode cannot read a file instead of inventing an outline", async () => {
    vi.stubEnv("OPS_API_URL", "");
    vi.stubEnv("OPS_ALLOW_WRITES", "1");
    const req = new NextRequest("http://localhost:3000/api/ops/fields/boundary-file", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: "{}",
    });
    const res = await opsPost(req, { params: Promise.resolve({ path }) });
    expect(res.status).toBe(405);
    expect(boundaryErrorKey((await res.json()).error)).toBe("fields.err.demo");
    vi.unstubAllEnvs();
  });
});

describe("readBoundaryFile", () => {
  afterEach(() => vi.unstubAllGlobals());

  const reply = (status: number, body: unknown) => {
    const spy = vi.fn<typeof fetch>(async () => new Response(JSON.stringify(body), { status }));
    vi.stubGlobal("fetch", spy);
    return spy;
  };
  const file = (name: string, bytes: Uint8Array<ArrayBuffer>) => new File([bytes], name);

  it("sends the name and the exact bytes, as JSON", async () => {
    const ok: BoundaryFileResult = { format: "kml", crs: null, warnings: [], boundaries: [], skipped: [] };
    const spy = reply(200, ok);
    const bytes = Uint8Array.from({ length: 100_000 }, (_, i) => (i * 7) % 256);
    const res = await readBoundaryFile(file("Érablière.kml", bytes));
    expect(res).toEqual({ ok: true, data: ok });
    const [url, init] = spy.mock.calls[0];
    expect(url).toBe("/api/ops/fields/boundary-file");
    expect(new Headers(init?.headers).get("content-type")).toBe("application/json");
    const sent = JSON.parse(String(init?.body));
    expect(sent.filename).toBe("Érablière.kml");
    expect(Buffer.from(sent.content_base64, "base64").equals(Buffer.from(bytes))).toBe(true);
  });

  it("does not upload a file that is too large", async () => {
    const spy = reply(200, {});
    const res = await readBoundaryFile(file("big.zip", new Uint8Array(MAX_FILE_BYTES + 1)));
    expect(res).toMatchObject({ ok: false, key: "fields.err.tooLarge" });
    expect(spy).not.toHaveBeenCalled();
  });

  it("turns a refusal code into a translated message", async () => {
    reply(400, { error: "The outline crosses itself.", code: "self_intersection" });
    expect(await readBoundaryFile(file("a.kml", new Uint8Array(3)))).toMatchObject({
      ok: false,
      key: "fields.err.crosses",
    });
  });

  it("keeps the server's own words, and the 403, for anything else", async () => {
    reply(403, { error: "operator may not POST" });
    expect(await readBoundaryFile(file("a.kml", new Uint8Array(3)))).toEqual({
      ok: false,
      key: undefined,
      error: "operator may not POST",
      forbidden: true,
    });
  });
});

describe("formatArea", () => {
  it("gives hectares and acres in the reader's number format", () => {
    expect(formatArea(64.75, "en")).toEqual({ ha: "64.8", ac: "160" });
    expect(formatArea(0.512, "fr")).toEqual({ ha: "0,51", ac: "1,3" });
    expect(formatArea(1234.5, "en")).toEqual({ ha: "1,234.5", ac: "3,050.5" });
  });
});
