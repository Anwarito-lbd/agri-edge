/**
 * Shrink the website's model by about a third, in a form every glTF viewer reads without a decoder.
 *
 * Run it on a fresh export (export_airframe.py --web), from any folder outside the site:
 *
 *   npm install @gltf-transform/core@4.5.1 @gltf-transform/extensions@4.5.1 @gltf-transform/functions@4.5.1 meshoptimizer
 *   node shrink_web_model.mjs raw.glb apps/web/public/models/airframe.glb
 *
 * Corners land on a 0.06 mm grid, far finer than a screen shows, and surface directions take 4 bytes, not 12.
 * Two things it leaves alone on purpose:
 * - No Meshopt or Draco. They save 100 kB more, but their decoders make the site's security policy allow WebAssembly.
 * - Each part keeps its own origin. The viewer spins and separates parts about it, and the usual
 *   `gltf-transform optimize` moves it.
 */
import { NodeIO } from "@gltf-transform/core";
import { KHRMeshQuantization } from "@gltf-transform/extensions";
import { dedup, prune, quantize, reorder, weld } from "@gltf-transform/functions";
import { MeshoptEncoder } from "meshoptimizer";

const [from, to] = process.argv.slice(2);
if (!to) throw new Error("usage: node shrink_web_model.mjs raw.glb out.glb");

const GRID = 16384; // steps in a metre

const snap = (doc) => {
  for (const mesh of doc.getRoot().listMeshes()) {
    for (const part of mesh.listPrimitives()) {
      const position = part.getAttribute("POSITION");
      position.setArray(position.getArray().map((v) => Math.round(v * GRID) / GRID));
    }
  }
};

await MeshoptEncoder.ready;
const io = new NodeIO().registerExtensions([KHRMeshQuantization]);
const doc = await io.read(from);
await doc.transform(
  dedup(),
  snap,
  weld(),
  reorder({ encoder: MeshoptEncoder }),
  quantize({ pattern: /^(NORMAL|TEXCOORD_0)$/, quantizeNormal: 8 }),
  prune(),
);
await io.write(to, doc);
