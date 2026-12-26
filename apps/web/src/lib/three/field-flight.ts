/**
 * The planned flight in 3D: a block of the real land, cut out like a model on a table, with the
 * aircraft flying its passes. The field starts dark and lights up where it has been photographed.
 *
 * Metres throughout; x is east, y is up, z is south. Heights are true to scale. The aircraft is
 * drawn larger than life (DRONE_SCALE), its camera view is not.
 */
import {
  AmbientLight, BufferGeometry, CanvasTexture, Color, DirectionalLight, DoubleSide, Float32BufferAttribute,
  Group, Line, LineBasicMaterial, Mesh, MeshBasicMaterial, MeshStandardMaterial, NeutralToneMapping,
  PerspectiveCamera, Scene, SRGBColorSpace, Vector3, WebGLRenderer,
} from "three";
import { OrbitControls } from "three/addons/controls/OrbitControls.js";

import { BASEMAPS } from "@/lib/basemap";
import { heightAt, type Heights } from "@/lib/land";
import { flightOf, toLatLng, type Plan, type XY } from "@/lib/planner";
import { addEnvironment, CANOLA, loadAirframe, propellers, reducedMotion, surviveContextLoss, viewPyramid } from "./model";

export type FlightView = "whole" | "ride";
export type FieldFlight = {
  /** Show the flight at this many seconds. */
  seek: (seconds: number) => void;
  setPlaying: (on: boolean) => void;
  setView: (view: FlightView) => void;
  dispose: () => void;
};

const SOIL = new Color(0x6d5339);
const GRID = 72; // squares along each side of the ground
const TILE = 256;

/** Half the side of the block of land shown around a plan, in metres. */
export const halfFor = (plan: Plan) => Math.max(...plan.field.flat().map(Math.abs)) * 1.3 + 40;
export const droneScale = (plan: Plan) => Math.round(Math.min(200, Math.max(20, halfFor(plan) / 5.2)));

/** Brighter and a little greyer, in place. Done by hand because Safari ignores a canvas `filter`. */
export function brighten(px: Uint8ClampedArray) {
  for (let i = 0; i < px.length; i += 4) {
    const [r, g, b] = [px[i], px[i + 1], px[i + 2]].map((c) => Math.min(255, c * 1.45));
    const grey = 0.213 * r + 0.715 * g + 0.072 * b;
    px[i] = grey + 0.85 * (r - grey);
    px[i + 1] = grey + 0.85 * (g - grey);
    px[i + 2] = grey + 0.85 * (b - grey);
  }
}

/** Satellite tiles stitched and cropped to the block. */
async function picture(plan: Plan, half: number): Promise<HTMLCanvasElement> {
  const { host, path, maxNativeZoom: z } = BASEMAPS.satellite;
  const n = 2 ** z;
  const px = ([x, y]: XY): XY => {
    const [lat, lng] = toLatLng([x, y], plan.origin);
    const s = Math.asinh(Math.tan((lat * Math.PI) / 180));
    return [((lng + 180) / 360) * n * TILE, ((1 - s / Math.PI) / 2) * n * TILE];
  };
  const [x0, y0] = px([-half, half]);
  const [x1, y1] = px([half, -half]);
  const out = document.createElement("canvas");
  out.width = out.height = 1024;
  const g = out.getContext("2d")!;
  g.imageSmoothingQuality = "high";
  g.fillStyle = "#7f8f5a";
  g.fillRect(0, 0, 1024, 1024);
  const sx = 1024 / (x1 - x0);
  const sy = 1024 / (y1 - y0);
  const jobs: Promise<void>[] = [];
  const pieces: [HTMLImageElement, number, number][] = [];
  for (let i = Math.floor(x0 / TILE); i * TILE < x1; i++) {
    for (let j = Math.floor(y0 / TILE); j * TILE < y1; j++) {
      jobs.push(new Promise((done) => {
        const img = new Image();
        img.crossOrigin = "anonymous";
        img.onload = () => {
          pieces.push([img, i, j]);
          done();
        };
        img.onerror = () => done(); // a missing tile leaves plain ground
        img.src = host + path.replace("{z}", String(z)).replace("{x}", String(i)).replace("{y}", String(j));
      }));
    }
  }
  await Promise.all(jobs);
  // Join the tiles at their own size first: scaling them one by one would show the seams.
  const joined = document.createElement("canvas");
  joined.width = Math.ceil(x1 - x0);
  joined.height = Math.ceil(y1 - y0);
  const k = joined.getContext("2d")!;
  for (const [img, i, j] of pieces) k.drawImage(img, Math.round(i * TILE - x0), Math.round(j * TILE - y0));
  const light = k.getImageData(0, 0, joined.width, joined.height);
  brighten(light.data);
  k.putImageData(light, 0, 0);
  g.drawImage(joined, 0, 0, joined.width * sx, joined.height * sy);
  return out;
}

export async function createFieldFlight(
  host: HTMLElement,
  plan: Plan,
  heights: Heights | null,
  onTime: (seconds: number) => void,
): Promise<FieldFlight> {
  const half = halfFor(plan);
  const [{ root, nodes }, ground] = await Promise.all([loadAirframe(), picture(plan, half)]);
  const still = reducedMotion();
  const low = heights ? Math.min(...heights.z) : 0;
  const up = (p: XY) => (heights ? heightAt(heights, p) - low : 0);

  const renderer = new WebGLRenderer({ antialias: true, alpha: true });
  renderer.toneMapping = NeutralToneMapping;
  const canvas = renderer.domElement;
  host.appendChild(canvas);
  const scene = new Scene();
  addEnvironment(renderer, scene, 0.5);
  const sun = new DirectionalLight(0xffffff, 2.4);
  sun.position.set(-1, 1.1, 0.7);
  scene.add(sun, new AmbientLight(0xffffff, 0.5));

  // The ground, and its cut sides.
  const pos: number[] = [];
  const uv: number[] = [];
  const index: number[] = [];
  const at = (i: number): number => -half + (2 * half * i) / GRID;
  for (let j = 0; j <= GRID; j++) for (let i = 0; i <= GRID; i++) {
    pos.push(at(i), up([at(i), at(j)]), -at(j));
    uv.push(i / GRID, j / GRID);
    if (i < GRID && j < GRID) {
      const a = j * (GRID + 1) + i;
      index.push(a, a + 1, a + GRID + 2, a, a + GRID + 2, a + GRID + 1);
    }
  }
  const land = new BufferGeometry();
  land.setAttribute("position", new Float32BufferAttribute(pos, 3));
  land.setAttribute("uv", new Float32BufferAttribute(uv, 2));
  land.setIndex(index);
  land.computeVertexNormals();
  const photo = new CanvasTexture(ground);
  photo.colorSpace = SRGBColorSpace;
  photo.anisotropy = renderer.capabilities.getMaxAnisotropy();
  scene.add(new Mesh(land, new MeshStandardMaterial({ map: photo, roughness: 1, envMapIntensity: 0.4 })));

  const depth = -half * 0.09;
  const side: number[] = [];
  const edge = (f: (k: number) => XY) => {
    for (let k = 0; k < GRID; k++) {
      const [p, q] = [f(k), f(k + 1)];
      const [a, b] = [[p[0], up(p), -p[1]], [q[0], up(q), -q[1]]];
      const [c, d] = [[p[0], depth, -p[1]], [q[0], depth, -q[1]]];
      side.push(...a, ...c, ...b, ...b, ...c, ...d);
    }
  };
  edge((k) => [at(k), -half]);
  edge((k) => [at(k), half]);
  edge((k) => [-half, at(k)]);
  edge((k) => [half, at(k)]);
  const wall = new BufferGeometry().setAttribute("position", new Float32BufferAttribute(side, 3));
  wall.computeVertexNormals();
  scene.add(new Mesh(wall, new MeshStandardMaterial({ color: SOIL, roughness: 1, side: DoubleSide })));

  // A shade over the field, wiped away strip by strip as it is photographed.
  const shade = document.createElement("canvas");
  shade.width = shade.height = 1024;
  const pen = shade.getContext("2d")!;
  const k = 1024 / (2 * half);
  const sheet = ([x, y]: XY): XY => [(x + half) * k, (half - y) * k];
  const shadeMap = new CanvasTexture(shade);
  shadeMap.colorSpace = SRGBColorSpace;
  scene.add(new Mesh(land, new MeshBasicMaterial({
    map: shadeMap, transparent: true, depthWrite: false, polygonOffset: true, polygonOffsetFactor: -2, polygonOffsetUnits: -2,
  })));
  const outline = () => {
    pen.beginPath();
    plan.field.forEach((p, i) => (i ? pen.lineTo(...sheet(p)) : pen.moveTo(...sheet(p))));
    pen.closePath();
  };
  function paint(line: number, done: number) {
    pen.globalCompositeOperation = "source-over";
    pen.clearRect(0, 0, 1024, 1024);
    pen.fillStyle = "rgba(16,34,56,.62)";
    outline();
    pen.fill();
    pen.globalCompositeOperation = "destination-out";
    pen.strokeStyle = "#000";
    pen.lineWidth = plan.swath * k;
    pen.lineCap = "butt";
    pen.beginPath();
    for (let i = 0; i <= line; i++) {
      const { a, b } = plan.lines[i];
      const f = i < line ? 1 : done;
      if (!f) continue;
      pen.moveTo(...sheet(a));
      pen.lineTo(...sheet([a[0] + (b[0] - a[0]) * f, a[1] + (b[1] - a[1]) * f]));
    }
    pen.stroke();
    pen.globalCompositeOperation = "source-over";
    pen.strokeStyle = "#fff";
    pen.lineWidth = 4;
    pen.lineJoin = "round";
    outline();
    pen.stroke();
    shadeMap.needsUpdate = true;
  }

  // The path, following the ground.
  const path: number[] = [];
  const follow = (a: XY, b: XY) => {
    const n = Math.max(1, Math.ceil(Math.hypot(b[0] - a[0], b[1] - a[1]) / 40));
    for (let i = 0; i <= n; i++) {
      const p: XY = [a[0] + ((b[0] - a[0]) * i) / n, a[1] + ((b[1] - a[1]) * i) / n];
      path.push(p[0], up(p) + plan.height, -p[1]);
    }
  };
  plan.lines.forEach((l) => follow(l.a, l.b));
  scene.add(new Line(
    new BufferGeometry().setAttribute("position", new Float32BufferAttribute(path, 3)),
    new LineBasicMaterial({ color: CANOLA, transparent: true, opacity: 0.55 }),
  ));

  const craft = new Group();
  root.scale.setScalar(droneScale(plan));
  const props = propellers(root, nodes);
  props.running(true);
  const view = viewPyramid(plan.height);
  craft.add(root, view);
  scene.add(craft);

  const camera = new PerspectiveCamera(32, 1, 5, half * 20);
  const controls = new OrbitControls(camera, canvas);
  controls.enablePan = false;
  controls.enableZoom = false; // the page scrolls; the wheel must not be taken from it
  controls.enableDamping = !still;
  controls.minPolarAngle = 0.35;
  controls.maxPolarAngle = 1.35;
  controls.autoRotate = !still;
  controls.autoRotateSpeed = 0.35;
  canvas.style.touchAction = "pan-y"; // sideways drag turns the land, up and down scrolls
  controls.addEventListener("start", () => (controls.autoRotate = false));

  const where = flightOf(plan);
  const pace = plan.seconds / 75; // the whole flight in a minute and a quarter
  let seconds = 0;
  let playing = false;
  let mode: FlightView = "whole";
  let turn = 0; // the aircraft's heading, eased
  let dirty = true;
  let frame = 0;
  let last = 0;
  let told = 0;

  const middle = new Vector3(0, up([0, 0]) * 0.6, 0);
  function whole() {
    const f = Math.min(1, camera.aspect / 1.35);
    controls.target.copy(middle);
    camera.position.set(half * 1.25, half * 1.5, half * 2.6).multiplyScalar(1.22 / f).add(middle);
    controls.update();
  }

  function show(ease: number) {
    const m = where(seconds);
    const y = up(m.at) + plan.height;
    craft.position.set(m.at[0], y, -m.at[1]);
    // The short way round, so a turn at the end of a pass does not spin.
    turn += Math.atan2(Math.sin(m.heading - turn), Math.cos(m.heading - turn)) * ease;
    craft.rotation.y = turn;
    paint(m.line, m.done);
    if (mode === "ride") {
      const back = half * 0.75;
      const goal = new Vector3(m.at[0] - Math.cos(turn) * back, y + back * 0.5, -m.at[1] + Math.sin(turn) * back);
      camera.position.lerp(goal, ease);
      controls.target.lerp(craft.position, ease);
      camera.lookAt(controls.target);
    }
    dirty = true;
  }

  function tick(ms: number) {
    frame = requestAnimationFrame(tick);
    const dt = Math.min(0.05, (ms - last) / 1000);
    last = ms;
    if (playing) {
      seconds = Math.min(plan.seconds, seconds + dt * pace);
      if (seconds >= plan.seconds) playing = false;
      props.spin(dt);
      show(1 - Math.exp(-dt * 5));
      if (ms - told > 200 || !playing) {
        told = ms;
        onTime(seconds);
      }
    }
    if ((mode === "whole" && controls.update(dt)) || dirty) {
      renderer.render(scene, camera);
      dirty = false;
    }
  }

  let seenOnce = false;
  const resize = new ResizeObserver(() => {
    const { clientWidth: w, clientHeight: h } = host;
    if (!w || !h) return;
    renderer.setPixelRatio(Math.min(window.devicePixelRatio, 2));
    renderer.setSize(w, h);
    camera.aspect = w / h;
    camera.updateProjectionMatrix();
    if (!seenOnce) whole();
    seenOnce = true;
    dirty = true;
  });
  resize.observe(host);
  const seen = new IntersectionObserver(([e]) => {
    cancelAnimationFrame(frame);
    if (e.isIntersecting) {
      last = performance.now();
      frame = requestAnimationFrame(tick);
    }
  });
  seen.observe(host);
  surviveContextLoss(host, renderer, () => {
    dirty = true;
  });
  show(1);

  return {
    seek(s) {
      seconds = s;
      show(1);
    },
    setPlaying(on) {
      if (on && seconds >= plan.seconds) seconds = 0;
      playing = on;
    },
    setView(next) {
      mode = next;
      controls.enabled = next === "whole";
      if (next === "whole") whole();
      else show(1);
      dirty = true;
    },
    dispose() {
      cancelAnimationFrame(frame);
      resize.disconnect();
      seen.disconnect();
      controls.dispose();
      photo.dispose();
      shadeMap.dispose();
      scene.environment?.dispose();
      renderer.dispose();
      renderer.forceContextLoss();
      canvas.remove();
    },
  };
}
