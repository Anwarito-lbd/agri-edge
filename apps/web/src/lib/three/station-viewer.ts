/**
 * The solar charging station in 3D, with the drone on its mat. Metres; x is east, y up, z south.
 * Everything is drawn here from lib/station.ts, except the drone, which is the model used elsewhere.
 */
import {
  BoxGeometry, CanvasTexture, CircleGeometry, CylinderGeometry, DirectionalLight, Group, Mesh, MeshBasicMaterial,
  MeshPhysicalMaterial, MeshStandardMaterial, NeutralToneMapping, PerspectiveCamera, PlaneGeometry, Raycaster,
  RingGeometry, Scene, ShadowMaterial, SRGBColorSpace, TorusGeometry, Vector2, Vector3, WebGLRenderer, Box3,
  type BufferGeometry, type Material, type Object3D,
} from "three";
import { OrbitControls } from "three/addons/controls/OrbitControls.js";

import { airframe } from "@/lib/airframe";
import { AT, SIZE, station, type StationPart } from "@/lib/station";
import { addEnvironment, CANOLA, loadAirframe, reducedMotion, surviveContextLoss } from "./model";
import { finishMaterials, studioRoom } from "./studio";

export type StationView = "corner" | "side" | "top";
export type StationViewer = {
  setPart: (part: StationPart | null) => void;
  setFolded: (on: boolean) => void;
  setView: (view: StationView) => void;
  dispose: () => void;
};

type XYZ = [number, number, number];
const VIEWS: Record<StationView, XYZ> = { corner: [0.62, 0.5, 0.85], side: [1, 0.16, 0], top: [0, 1, 0.001] };
/** Where to stand to see each part. */
const FROM: Record<StationPart, XYZ> = {
  panels: [0.5, 0.75, 1], battery: [0.75, 0.12, 0.8], lamp: [0.5, 0.25, -1], mat: [0.7, 0.55, 0.8], cabinet: [0.6, 0.4, 1],
};
const NAVY = 0x1a4576;
const [DECK_W, DECK_H, DECK_D] = SIZE.deck;
const DECK_TOP = 0.56;
const HINGE = DECK_TOP + 0.42; // the low, south edge of the panels: just above the boxes

/** One panel's face: dark cells between fine silver lines. */
function cells(): CanvasTexture {
  const c = document.createElement("canvas");
  c.width = 384;
  c.height = 512;
  const g = c.getContext("2d")!;
  g.fillStyle = "#0b1a30";
  g.fillRect(0, 0, 384, 512);
  g.strokeStyle = "#8fa3b8";
  g.lineWidth = 2;
  for (let x = 1; x < 6; x++) g.strokeRect(x * 64, -4, 0, 520);
  for (let y = 1; y < 8; y++) g.strokeRect(-4, y * 64, 392, 0);
  const t = new CanvasTexture(c);
  t.colorSpace = SRGBColorSpace;
  t.anisotropy = 8;
  return t;
}

function gapLabel(): CanvasTexture {
  const c = document.createElement("canvas");
  c.width = 256;
  c.height = 128;
  const g = c.getContext("2d")!;
  g.font = "700 96px Archivo, system-ui, sans-serif";
  g.textAlign = "center";
  g.textBaseline = "middle";
  g.fillStyle = "#1a4576";
  g.fillText(`${station.trailer_gap_m} m`, 128, 68);
  const t = new CanvasTexture(c);
  t.colorSpace = SRGBColorSpace;
  t.anisotropy = 8;
  return t;
}

function build() {
  const metal = new MeshStandardMaterial({ color: 0xb9c0c7, metalness: 0.7, roughness: 0.4 });
  const dark = new MeshStandardMaterial({ color: 0x23272c, roughness: 0.8 });
  const navy = new MeshStandardMaterial({ color: NAVY, roughness: 0.5 });
  const white = new MeshPhysicalMaterial({ color: 0xf3f4ef, roughness: 0.5, clearcoat: 0.3 });
  const steel = new MeshStandardMaterial({ color: 0x8b959e, metalness: 0.5, roughness: 0.5 });
  const yellow = new MeshStandardMaterial({ color: CANOLA, roughness: 0.6 });
  const all = new Group();
  const parts = new Map<StationPart, Group>();
  const group = (part: StationPart | null, x = 0, y = 0, z = 0) => {
    const g = new Group();
    g.position.set(x, y, z);
    all.add(g);
    if (part) parts.set(part, g);
    return g;
  };
  const put = (to: Object3D, shape: BufferGeometry, material: Material | Material[], [x, y, z]: XYZ) => {
    const m = new Mesh(shape, material);
    m.position.set(x, y, z);
    m.castShadow = m.receiveShadow = true;
    to.add(m);
    return m;
  };
  const box = (to: Object3D, size: XYZ, material: Material | Material[], at: XYZ) => put(to, new BoxGeometry(...size), material, at);
  const rod = (to: Object3D, r: number, length: number, material: Material, at: XYZ) => put(to, new CylinderGeometry(r, r, length, 24), material, at);

  // Trailer: deck, two wheels, a tongue with a stand and a hitch.
  const trailer = group(null, AT.trailer[0], 0, AT.trailer[1]);
  box(trailer, [DECK_W, DECK_H, DECK_D], metal, [0, DECK_TOP - DECK_H / 2, 0]);
  box(trailer, [DECK_W + 0.02, 0.09, 0.04], navy, [0, DECK_TOP - 0.1, DECK_D / 2 - 0.02]);
  box(trailer, [DECK_W + 0.02, 0.09, 0.04], navy, [0, DECK_TOP - 0.1, -DECK_D / 2 + 0.02]);
  for (const side of [-1, 1]) {
    const z = side * (DECK_D / 2 + 0.1);
    put(trailer, new TorusGeometry(0.21, 0.075, 16, 48), dark, [0.12, 0.285, z]);
    rod(trailer, 0.15, 0.09, metal, [0.12, 0.285, z]).rotation.x = Math.PI / 2;
    box(trailer, [0.72, 0.03, 0.2], navy, [0.12, 0.6, z]);
  }
  rod(trailer, 0.025, DECK_D + 0.2, dark, [0.12, 0.285, 0]).rotation.x = Math.PI / 2;
  box(trailer, [1.05, 0.07, 0.07], navy, [-DECK_W / 2 - 0.45, DECK_TOP - 0.1, 0]);
  rod(trailer, 0.05, 0.12, metal, [-DECK_W / 2 - 0.97, DECK_TOP - 0.06, 0]);
  rod(trailer, 0.025, 0.44, metal, [-DECK_W / 2 - 0.75, 0.25, 0]);
  rod(trailer, 0.08, 0.02, metal, [-DECK_W / 2 - 0.75, 0.02, 0]);

  // Panels, hinged along the south edge, with the legs that hold the north edge up.
  const [wide, slope] = SIZE.panel;
  const face = new MeshPhysicalMaterial({ map: cells(), roughness: 0.22, clearcoat: 1, clearcoatRoughness: 0.05 });
  const panels = group("panels", 0, HINGE, slope / 2);
  const hinge = new Group();
  panels.add(hinge);
  for (const side of [-1, 1]) {
    box(hinge, [wide, 0.035, slope], [metal, metal, face, dark, metal, metal], [side * (wide / 2 + 0.008), 0, -slope / 2]);
    box(hinge, [0.04, 0.04, slope], metal, [side * (wide - 0.12), -0.036, -slope / 2]);
    rod(panels, 0.02, HINGE - DECK_TOP, metal, [side * (wide - 0.12), (DECK_TOP - HINGE) / 2, -0.03]);
  }
  const legs = [-1, 1].map((side) => rod(panels, 0.02, 1, metal, [side * (wide - 0.12), 0, -slope + 0.05]));
  const fold = (amount: number) => {
    const tilt = ((station.tilt_deg * Math.PI) / 180) * (1 - amount);
    hinge.rotation.x = tilt;
    hinge.position.y = 0;
    const top = Math.sin(tilt) * (slope - 0.05);
    for (const leg of legs) {
      leg.scale.y = HINGE - DECK_TOP + top;
      leg.position.y = (DECK_TOP - HINGE + top) / 2;
    }
  };

  // Station battery and charger, in the shade.
  const battery = group("battery", 0, DECK_TOP, 0.1);
  const [bw, bh, bd] = SIZE.box;
  for (const [x, trim] of [[-0.42, yellow], [0.42, navy]] as const) {
    box(battery, [bw, bh, bd], white, [x, bh / 2, 0]);
    box(battery, [bw + 0.012, 0.035, bd + 0.012], trim, [x, bh * 0.8, 0]);
    for (let i = 0; i < 4; i++) box(battery, [0.2, 0.012, 0.012], dark, [x + 0.12, 0.07 + i * 0.032, bd / 2]);
  }

  // Lamp on a mast at the corner nearest the mat.
  const lamp = group("lamp", DECK_W / 2 - 0.08, DECK_TOP, -DECK_D / 2 + 0.06);
  rod(lamp, 0.022, 0.95, metal, [0, 0.475, 0]);
  const glow = new MeshStandardMaterial({ color: 0xd3222a, emissive: 0xd3222a, emissiveIntensity: 0.9, roughness: 0.3 });
  const off = new MeshStandardMaterial({ color: 0x1f4a34, roughness: 0.3 });
  rod(lamp, 0.055, 0.1, off, [0, 1, 0]);
  rod(lamp, 0.055, 0.1, glow, [0, 1.11, 0]);
  rod(lamp, 0.06, 0.02, dark, [0, 0.94, 0]);
  rod(lamp, 0.06, 0.02, dark, [0, 1.055, 0]);
  rod(lamp, 0.065, 0.03, dark, [0, 1.175, 0]);

  // Landing mat.
  const mat = group("mat", AT.mat[0], 0, AT.mat[1]);
  rod(mat, SIZE.matRadius, 0.02, navy, [0, 0.01, 0]).geometry = new CylinderGeometry(SIZE.matRadius, SIZE.matRadius, 0.02, 72);
  const ring = put(mat, new RingGeometry(SIZE.matRadius * 0.84, SIZE.matRadius * 0.93, 72), yellow, [0, 0.0215, 0]);
  ring.rotation.x = -Math.PI / 2;
  ring.castShadow = false;

  // Charging cabinet on bare ground.
  const cabinet = group("cabinet", AT.cabinet[0], 0, AT.cabinet[1]);
  const [cw, ch, cd] = SIZE.cabinet;
  const soil = put(cabinet, new CircleGeometry(0.85, 48), new MeshStandardMaterial({ color: 0x8d7a60, roughness: 1 }), [0, 0.004, 0]);
  soil.rotation.x = -Math.PI / 2;
  soil.castShadow = false;
  box(cabinet, [cw, ch, cd], steel, [0, 0.06 + ch / 2, 0]);
  for (const x of [-1, 1]) for (const z of [-1, 1]) box(cabinet, [0.06, 0.06, 0.06], dark, [x * (cw / 2 - 0.05), 0.03, z * (cd / 2 - 0.05)]);
  box(cabinet, [cw - 0.08, ch - 0.1, 0.012], metal, [0, 0.06 + ch / 2, cd / 2]);
  box(cabinet, [cw - 0.08, 0.05, 0.02], yellow, [0, 0.06 + ch * 0.82, cd / 2]);
  for (let i = 0; i < 6; i++) box(cabinet, [0.3, 0.012, 0.02], dark, [0, 0.16 + i * 0.035, cd / 2]);
  box(cabinet, [0.03, 0.16, 0.03], dark, [cw / 2 - 0.1, 0.06 + ch / 2, cd / 2 + 0.01]);

  // The distance between trailer and mat, marked on the ground.
  const ink = new MeshBasicMaterial({ color: NAVY });
  const from = -DECK_D / 2, to = AT.mat[1] + SIZE.matRadius;
  const marks = group(null, -0.35);
  const line = (w: number, d: number, z: number) => {
    const m = new Mesh(new PlaneGeometry(w, d).rotateX(-Math.PI / 2), ink);
    m.position.set(0, 0.006, z);
    marks.add(m);
  };
  const middle = (from + to) / 2;
  const each = (from - to - 1) / 2;
  line(0.022, each, from - each / 2);
  line(0.022, each, to + each / 2);
  line(0.24, 0.022, from);
  line(0.24, 0.022, to);
  const label = new Mesh(new PlaneGeometry(1.5, 0.75).rotateX(-Math.PI / 2), new MeshBasicMaterial({ map: gapLabel(), transparent: true }));
  label.position.set(0, 0.007, middle);
  marks.add(label);

  return { all, parts, trailer, fold };
}

export async function createStationViewer(host: HTMLElement, onPick: (part: StationPart | null) => void): Promise<StationViewer> {
  const [{ root }] = await Promise.all([loadAirframe(), document.fonts?.load("700 96px Archivo")]);
  finishMaterials(root);
  const still = reducedMotion();
  const { all, parts, trailer, fold } = build();
  root.position.y = 0.02 - airframe.camera.ground_z_m;
  root.rotation.y = 0.5;
  parts.get("mat")!.add(root);

  const renderer = new WebGLRenderer({ antialias: true, alpha: true });
  renderer.toneMapping = NeutralToneMapping;
  renderer.shadowMap.enabled = true;
  const canvas = renderer.domElement;
  host.appendChild(canvas);
  const scene = new Scene();
  addEnvironment(renderer, scene, 0.8, studioRoom);
  const sun = new DirectionalLight(0xfff3dc, 2.4);
  sun.position.set(4.5, 8, 3);
  sun.target.position.set(0.8, 0, -3);
  sun.castShadow = true;
  sun.shadow.mapSize.set(2048, 2048);
  sun.shadow.radius = 4;
  sun.shadow.normalBias = 0.01;
  Object.assign(sun.shadow.camera, { left: -5, right: 5, top: 5, bottom: -5, near: 1, far: 20 });
  const floor = new Mesh(new PlaneGeometry(30, 30), new ShadowMaterial({ color: 0x14281d, opacity: 0.3 }));
  floor.rotation.x = -Math.PI / 2;
  floor.receiveShadow = true;
  scene.add(sun, sun.target, floor, all);

  const camera = new PerspectiveCamera(30, 1, 0.05, 60);
  const controls = new OrbitControls(camera, canvas);
  controls.enablePan = false;
  controls.enableZoom = false; // the page scrolls; the wheel must not be taken from it
  controls.enableDamping = !still;
  controls.dampingFactor = 0.08;
  controls.maxPolarAngle = 1.5; // stay above the ground
  canvas.style.touchAction = "pan-y";

  let folded = 0, foldTo = 0;
  fold(0);
  const whole = [...all.children];
  /** The corners of everything shown, and their middle. */
  const frameOf = (things: Object3D[]) => {
    const total = new Box3();
    const corners = things.flatMap((thing) => {
      const { min, max } = new Box3().setFromObject(thing);
      total.expandByPoint(min).expandByPoint(max);
      return [min.x, max.x].flatMap((x) => [min.y, max.y].flatMap((y) => [min.z, max.z].map((z) => new Vector3(x, y, z))));
    });
    return { corners, middle: total.getCenter(new Vector3()) };
  };
  let shown = frameOf(whole);
  const target = shown.middle.clone();
  let distance = 15;
  let direction: Vector3 | null = null;
  let part: StationPart | null = null;
  let dirty = true, visible = true, started = false, frame = 0, last = 0;
  controls.target.copy(target);
  camera.position.copy(target).addScaledVector(new Vector3(...VIEWS.corner).normalize(), distance);

  /** Where to look and how far back to stand, along `back`, for everything shown to fill the frame. */
  const right = new Vector3(), above = new Vector3(), at = new Vector3();
  const fit = (back: Vector3) => {
    const tall = Math.tan((camera.fov * Math.PI) / 360) * 0.92, wide = tall * camera.aspect;
    right.crossVectors(camera.up, back).normalize();
    above.crossVectors(back, right);
    target.copy(shown.middle);
    let away = 15;
    for (let pass = 0; pass < 4; pass++) {
      const seen = shown.corners.map((c) => {
        at.copy(c).sub(target);
        return { x: at.dot(right), y: at.dot(above), z: at.dot(back) };
      });
      away = Math.max(1.6, ...seen.map((c) => c.z + Math.max(Math.abs(c.x) / wide, Math.abs(c.y) / tall)));
      if (pass === 3) break;
      const xs = seen.map((c) => c.x / (away - c.z)), ys = seen.map((c) => c.y / (away - c.z));
      target.addScaledVector(right, ((Math.min(...xs) + Math.max(...xs)) / 2) * away);
      target.addScaledVector(above, ((Math.min(...ys) + Math.max(...ys)) / 2) * away);
    }
    return away;
  };

  function tick(ms: number) {
    frame = requestAnimationFrame(tick);
    const dt = Math.min(0.05, (ms - last) / 1000);
    last = ms;
    const k = still ? 1 : 1 - Math.exp(-dt * 5);
    if (Math.abs(foldTo - folded) > 1e-4) {
      folded += (foldTo - folded) * k;
      fold(folded);
      dirty = true;
    }
    const offset = camera.position.clone().sub(controls.target).normalize();
    if (direction) {
      offset.lerp(direction, k).normalize();
      if (offset.distanceTo(direction) < 0.004) direction = null;
      dirty = true;
    }
    const away = fit(offset);
    if (controls.target.distanceTo(target) > 1e-3 || Math.abs(away - distance) > 1e-3) {
      controls.target.lerp(target, started ? k : 1);
      distance += (away - distance) * (started ? k : 1);
      dirty = true;
    }
    started = true;
    camera.position.copy(controls.target).addScaledVector(offset, distance);
    if (controls.update(dt) || dirty) renderer.render(scene, camera);
    dirty = false;
  }

  const resize = new ResizeObserver(() => {
    const { clientWidth: w, clientHeight: h } = host;
    if (!w || !h) return;
    renderer.setPixelRatio(Math.min(window.devicePixelRatio, 2));
    renderer.setSize(w, h);
    camera.aspect = w / h;
    camera.updateProjectionMatrix();
    dirty = true;
  });
  resize.observe(host);
  const run = (on: boolean) => {
    cancelAnimationFrame(frame);
    if (!on) return;
    last = performance.now();
    frame = requestAnimationFrame(tick);
  };
  const seen = new IntersectionObserver(([e]) => {
    if (e.isIntersecting !== visible) run((visible = e.isIntersecting));
  });
  seen.observe(host);
  controls.addEventListener("start", () => (direction = null));

  // A tap picks a part; a drag does not.
  const down = new Vector2();
  const ray = new Raycaster();
  canvas.addEventListener("pointerdown", (e) => void down.set(e.clientX, e.clientY));
  canvas.addEventListener("pointerup", (e) => {
    if (down.distanceTo(new Vector2(e.clientX, e.clientY)) > 5) return;
    const r = canvas.getBoundingClientRect();
    ray.setFromCamera(new Vector2(((e.clientX - r.left) / r.width) * 2 - 1, 1 - ((e.clientY - r.top) / r.height) * 2), camera);
    let hit: Object3D | null = ray.intersectObject(all, true)[0]?.object ?? null;
    const owner = () => [...parts].find(([, g]) => g === hit)?.[0];
    while (hit && !owner()) hit = hit.parent;
    onPick(owner() ?? null);
  });
  run(true);
  surviveContextLoss(host, renderer, () => (dirty = true));

  return {
    setPart(next) {
      if (next === part) return;
      part = next;
      // What stands on the trailer is shown with all of it, so the picture never cuts the trailer in half.
      const alone = next === "mat" || next === "cabinet";
      shown = frameOf(!next ? whole : alone ? [parts.get(next)!] : [trailer, parts.get("panels")!, parts.get("lamp")!]);
      direction = new Vector3(...(next ? FROM[next] : VIEWS.corner)).normalize();
    },
    setFolded(on) {
      foldTo = on ? 1 : 0;
    },
    setView(view) {
      direction = new Vector3(...VIEWS[view]).normalize();
    },
    dispose() {
      cancelAnimationFrame(frame);
      resize.disconnect();
      seen.disconnect();
      controls.dispose();
      scene.environment?.dispose();
      renderer.dispose();
      renderer.forceContextLoss();
      canvas.remove();
    },
  };
}
