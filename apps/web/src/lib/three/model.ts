import {
  BufferGeometry, DoubleSide, Float32BufferAttribute, Group, LineBasicMaterial, LineSegments,
  Mesh, MeshBasicMaterial, MeshStandardMaterial, PMREMGenerator, RingGeometry,
  type Object3D, type Scene, type WebGLRenderer,
} from "three";
import { RoomEnvironment } from "three/addons/environments/RoomEnvironment.js";
import { GLTFLoader } from "three/addons/loaders/GLTFLoader.js";

import { airframe, MODEL_URL } from "@/lib/airframe";

export const CANOLA = 0xf5c400;

let loading: Promise<Group> | undefined;

/** A fresh copy of the aircraft. The file is fetched once; materials are per node so they can fade. */
export async function loadAirframe(): Promise<{ root: Group; nodes: Map<string, Object3D> }> {
  loading ??= new GLTFLoader().loadAsync(MODEL_URL).then((g) => g.scene);
  let source: Group;
  try {
    source = await loading;
  } catch (e) {
    loading = undefined; // let the next visit try again
    throw e;
  }
  const root = source.clone(true);
  const nodes = new Map<string, Object3D>();
  for (const node of root.children) {
    nodes.set(node.name, node);
    node.traverse((o) => {
      if (!(o instanceof Mesh)) return;
      o.castShadow = true;
      o.material = (o.material as MeshStandardMaterial).clone();
    });
  }
  return { root, nodes };
}

/** At speed the yellow tips read as a ring and the blades as a faint disc. */
export function propellers(root: Group, nodes: Map<string, Object3D>) {
  const tip = (airframe.prop_diameter_in * 0.0254) / 2;
  const ring = new RingGeometry(tip * 0.9, tip, 48).rotateX(-Math.PI / 2);
  const disc = new RingGeometry(0.02, tip * 0.9, 48).rotateX(-Math.PI / 2);
  const blades: MeshStandardMaterial[] = [];
  const blurs: Mesh[] = [];
  const props = [1, 2, 3, 4].map((n) => nodes.get(`prop_${n}`)!);
  for (const prop of props) {
    prop.traverse((o) => {
      if (o instanceof Mesh) blades.push(o.material as MeshStandardMaterial);
    });
    for (const [g, color, opacity] of [[ring, CANOLA, 0.4], [disc, 0x20262c, 0.1]] as const) {
      const blur = new Mesh(g, new MeshBasicMaterial({
        color, opacity, transparent: true, side: DoubleSide, depthWrite: false,
      }));
      blur.position.copy(prop.position);
      blurs.push(blur);
      root.add(blur);
    }
  }
  return {
    running(on: boolean) {
      for (const m of blades) {
        m.transparent = on;
        m.opacity = on ? 0.45 : 1;
      }
      for (const b of blurs) b.visible = on;
    },
    spin: (dt: number) => props.forEach((p, i) => (p.rotation.y += dt * 23 * (i % 2 ? 1 : -1))),
  };
}

/** Something for the metal and carbon to reflect. */
export function addEnvironment(renderer: WebGLRenderer, scene: Scene, intensity: number, room: () => Scene = () => new RoomEnvironment()) {
  const build = () => {
    const pmrem = new PMREMGenerator(renderer);
    scene.environment = pmrem.fromScene(room(), 0.04).texture;
    pmrem.dispose();
  };
  scene.environmentIntensity = intensity;
  build();
  // The reflections live only on the graphics card, so they go when its context does.
  renderer.domElement.addEventListener("webglcontextrestored", build);
}

/**
 * A browser may take a page's graphics context away (a phone short of memory, a driver
 * restart). `data-lost` on the host then brings the still picture back (show.css), and the
 * scene is redrawn if the context returns.
 */
export function surviveContextLoss(host: HTMLElement, renderer: WebGLRenderer, redraw: () => void) {
  const canvas = renderer.domElement;
  canvas.addEventListener("webglcontextlost", () => {
    if (canvas.isConnected) host.dataset.lost = ""; // dispose() ends the context on purpose
  });
  canvas.addEventListener("webglcontextrestored", () => {
    delete host.dataset.lost;
    redraw();
  });
}

/**
 * What the camera sees, from the lens down `depth` metres. The angles are the
 * sensor's own, so the shape is right even where the scale is not. The wide side
 * runs across the aircraft (z here; x is the nose, y is up).
 */
export function viewPyramid(depth: number): Group {
  const tan = (deg: number) => Math.tan((deg * Math.PI) / 180);
  const x = depth * tan(airframe.camera.half_along_deg);
  const z = depth * tan(airframe.camera.half_across_deg);
  const c = [[x, -depth, z], [-x, -depth, z], [-x, -depth, -z], [x, -depth, -z]];
  const faces: number[] = [];
  const lines: number[] = [];
  c.forEach((p, i) => {
    const q = c[(i + 1) % 4];
    faces.push(0, 0, 0, ...p, ...q);
    lines.push(0, 0, 0, ...p, ...p, ...q);
  });
  const sides = new BufferGeometry().setAttribute("position", new Float32BufferAttribute(faces, 3));
  const edges = new BufferGeometry().setAttribute("position", new Float32BufferAttribute(lines, 3));
  const group = new Group();
  group.add(
    new Mesh(sides, new MeshBasicMaterial({
      color: CANOLA, transparent: true, opacity: 0.13, side: DoubleSide, depthWrite: false,
    })),
    new LineSegments(edges, new LineBasicMaterial({ color: CANOLA, transparent: true, opacity: 0.9 })),
  );
  return group;
}

export const reducedMotion = () => window.matchMedia("(prefers-reduced-motion: reduce)").matches;
