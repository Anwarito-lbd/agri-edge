import {
  BufferAttribute, BufferGeometry, Color, ConeGeometry, CylinderGeometry, Float32BufferAttribute, Group,
  IcosahedronGeometry, Mesh, MeshBasicMaterial, MeshStandardMaterial, SphereGeometry, Vector3,
} from "three";
import { mergeGeometries } from "three/addons/utils/BufferGeometryUtils.js";

/** Small repeatable random numbers, so every visitor sees the same field. */
export function random(seed: number) {
  return () => {
    seed = (seed * 1664525 + 1013904223) >>> 0;
    return seed / 4294967296;
  };
}

/** A seedling: leaves arching out of one point. */
export function seedling(leaves: number, length: number, rise: number, width: number) {
  const p: number[] = [];
  for (let i = 0; i < leaves; i++) {
    const a = (i / leaves) * Math.PI * 2;
    const l = length * (i % 2 ? 0.8 : 1);
    const at = (r: number, y: number, side: number) => [
      Math.cos(a) * r - Math.sin(a) * side, y, Math.sin(a) * r + Math.cos(a) * side,
    ];
    const base = at(0, 0, 0);
    const left = at(l * 0.55, rise, width);
    const right = at(l * 0.55, rise, -width);
    const tip = at(l, rise * 0.7, 0);
    p.push(...base, ...left, ...right, ...left, ...tip, ...right);
  }
  const g = new BufferGeometry().setAttribute("position", new Float32BufferAttribute(p, 3));
  g.computeVertexNormals();
  return g;
}

const WHITE = new MeshStandardMaterial({ color: 0xffffff, roughness: 0.35 });
const PUPIL = new MeshBasicMaterial({ color: 0x15202b });
const BALL = new SphereGeometry(1, 20, 14);

/** Two googly eyes. `look` turns them toward a point in the world. */
export function googlyEyes(radius: number) {
  const group = new Group();
  const eyes = [-1, 1].map((side) => {
    const eye = new Group();
    const white = new Mesh(BALL, WHITE);
    const pupil = new Mesh(BALL, PUPIL);
    pupil.scale.setScalar(0.5);
    pupil.position.z = 0.62;
    eye.add(white, pupil);
    eye.scale.setScalar(radius);
    eye.position.x = side * radius * 0.98;
    group.add(eye);
    return eye;
  });
  return { group, look: (at: Vector3) => eyes.forEach((e) => e.lookAt(at)) };
}

/** Paint a geometry one colour, so differently coloured parts can share one mesh. */
export function painted(g: BufferGeometry, color: number) {
  const plain = g.index ? g.toNonIndexed() : g;
  for (const name of Object.keys(plain.attributes)) {
    if (name !== "position" && name !== "normal") plain.deleteAttribute(name);
  }
  const c = new Color(color);
  const n = plain.attributes.position.count;
  const rgb = new Float32Array(n * 3);
  for (let i = 0; i < n; i++) c.toArray(rgb, i * 3);
  return plain.setAttribute("color", new BufferAttribute(rgb, 3));
}

/** One leaf along +x, creased down the middle and drooping toward its tip. */
function leaf(length: number, width: number, droop: number) {
  const outline = [0, 0.75, 1, 0.7, 0];
  const p: number[] = [];
  const at = (i: number, side: number) => {
    const s = i / 4;
    return [s * length, 0.22 * s * length - droop * s * s * length + (side ? width * 0.18 : 0), side * outline[i] * width * 0.5];
  };
  for (let i = 0; i < 4; i++) for (const side of [-1, 1]) {
    const [a, b, c, d] = [at(i, 0), at(i + 1, 0), at(i + 1, side), at(i, side)];
    if (side > 0) p.push(...a, ...c, ...b, ...a, ...d, ...c);
    else p.push(...a, ...b, ...c, ...a, ...c, ...d);
  }
  const g = new BufferGeometry().setAttribute("position", new Float32BufferAttribute(p, 3));
  g.computeVertexNormals();
  return g;
}

export const SUSPECTS = ["kochia", "horseweed", "ragweed", "pigweed", "waterhemp", "canola"] as const;
export type Suspect = (typeof SUSPECTS)[number];

/**
 * The plants of the line-up: drawn figures, but each with the habit that tells it
 * apart (kochia is a bush, horseweed one leafy pole, pigweed broad leaves on a red stem).
 * Heights are in metres and within what each species reaches.
 */
export function plant(kind: Suspect): { geometry: BufferGeometry; height: number; face: number } {
  const rand = random(SUSPECTS.indexOf(kind) * 97 + 11);
  const parts: BufferGeometry[] = [];
  const stem = (h: number, r: number, color: number) =>
    parts.push(painted(new CylinderGeometry(r * 0.45, r, h, 7).translate(0, h / 2, 0), color));
  const leaves = (n: number, from: number, to: number, size: (s: number) => [number, number], droop: number, colors: number[], out = 0) => {
    for (let i = 0; i < n; i++) {
      const s = i / (n - 1);
      const [l, w] = size(s);
      parts.push(painted(
        leaf(l, w, droop + rand() * 0.15).translate(out, 0, 0).rotateY(i * 2.4 + rand() * 0.3).translate(0, from + (to - from) * s, 0),
        colors[i % colors.length],
      ));
    }
  };
  const spike = (x: number, y: number, z: number, h: number, r: number, color: number, lean = 0) =>
    parts.push(painted(new ConeGeometry(r, h, 7).translate(0, h / 2, 0).rotateZ(-lean).rotateY(Math.atan2(-z, x)).translate(x, y, z), color));

  if (kind === "kochia") {
    stem(0.5, 0.035, 0x8b4a3a);
    // A dense egg of fine leaves, reddening as it does in fall.
    for (let i = 0; i < 520; i++) {
      const v = (i + 0.5) / 520;
      const y = 1 - 2 * v;
      const r = Math.sqrt(1 - y * y);
      const a = i * 2.39996;
      const g = leaf(0.24, 0.035, 0.1).rotateZ(Math.asin(y) * 0.9 + 0.35).rotateY(-a);
      const [x, z] = [Math.cos(a) * r, Math.sin(a) * r];
      parts.push(painted(g.translate(x * 0.27, 0.62 + y * 0.42, z * 0.27), [0x9c4038, 0x7d3a35, 0xb2553f, 0x6f6a38][i % 4]));
    }
    return { geometry: mergeGeometries(parts), height: 1.2, face: 0.72 };
  }
  if (kind === "horseweed") {
    stem(1.45, 0.024, 0x7d9150);
    leaves(74, 0.1, 1.2, (s) => [0.3 - s * 0.14, 0.036], 0.5, [0x5f8a43, 0x6c9850, 0x54803c]);
    for (let i = 0; i < 46; i++) {
      const s = i / 45, a = i * 2.4, r = (1 - s) * 0.19 + 0.02;
      parts.push(painted(new IcosahedronGeometry(0.02, 0).translate(Math.cos(a) * r, 1.2 + s * 0.38, Math.sin(a) * r), i % 3 ? 0xf3f0dc : 0xe9d98a));
    }
    return { geometry: mergeGeometries(parts), height: 1.6, face: 1.02 };
  }
  if (kind === "ragweed") {
    stem(0.85, 0.028, 0x7c8a4a);
    // Each leaf is cut into fingers.
    for (let i = 0; i < 15; i++) {
      const s = i / 14, l = 0.44 - s * 0.2, y = 0.12 + s * 0.62;
      const fingers: BufferGeometry[] = [];
      for (let f = 0; f < 5; f++) for (const side of [-1, 1]) {
        fingers.push(leaf(l * 0.42 * (1 - f * 0.14), 0.036, 0.1).rotateY(side * 0.95).translate(l * (0.2 + f * 0.17), l * (0.05 + f * 0.02), 0));
      }
      fingers.push(leaf(l * 1.15, 0.04, 0.15));
      parts.push(painted(mergeGeometries(fingers).rotateY(i * 2.4).translate(0, y, 0), [0x4d8b4f, 0x5c9a58][i % 2]));
    }
    for (let i = 0; i < 6; i++) {
      const a = i * 1.05, r = i ? 0.15 : 0;
      spike(Math.cos(a) * r, 0.78, Math.sin(a) * r, i ? 0.24 : 0.36, 0.026, 0xc9c35a, i ? 0.25 : 0);
    }
    return { geometry: mergeGeometries(parts), height: 1.15, face: 0.62 };
  }
  if (kind === "pigweed") {
    stem(1.05, 0.045, 0xb8394a);
    leaves(22, 0.18, 0.95, (s) => [0.36 - s * 0.14, 0.19 - s * 0.07], 0.35, [0x3f7a3e, 0x4b8a45], 0.06);
    spike(0, 0.92, 0, 0.42, 0.085, 0x9aa957);
    for (let i = 0; i < 7; i++) spike(Math.cos(i * 0.9) * 0.05, 0.92, Math.sin(i * 0.9) * 0.05, 0.22, 0.05, 0x8b9c4c, 0.55);
    return { geometry: mergeGeometries(parts), height: 1.34, face: 0.72 };
  }
  if (kind === "waterhemp") {
    stem(1.6, 0.03, 0xc26a5a);
    leaves(34, 0.2, 1.4, (s) => [0.36 - s * 0.16, 0.075], 0.4, [0x4f9150, 0x5ea35b], 0.04);
    for (let i = 0; i < 11; i++) {
      const a = i * 2.4, s = i / 10, r = 0.05 + (1 - s) * 0.1;
      spike(Math.cos(a) * r, 1.15 + s * 0.35, Math.sin(a) * r, 0.42, 0.022, 0xb79a6a, (1 - s) * 0.5);
    }
    return { geometry: mergeGeometries(parts), height: 1.92, face: 1.12 };
  }
  stem(1.1, 0.026, 0x7fa35a);
  leaves(12, 0.1, 0.62, (s) => [0.38 - s * 0.18, 0.17 - s * 0.08], 0.45, [0x5d9a78, 0x6ba886]);
  for (let i = 0; i < 44; i++) {
    const s = i / 43, a = i * 2.4, r = 0.15 - s * 0.11;
    parts.push(painted(new IcosahedronGeometry(0.036, 0).scale(1, 0.55, 1).translate(Math.cos(a) * r, 0.9 + s * 0.36, Math.sin(a) * r), i % 4 ? 0xf5c400 : 0xffdc3d));
  }
  return { geometry: mergeGeometries(parts), height: 1.28, face: 0.6 };
}
