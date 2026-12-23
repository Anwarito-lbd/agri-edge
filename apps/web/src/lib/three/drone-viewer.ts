import {
  Box3, DirectionalLight, Group, Mesh, NeutralToneMapping, PerspectiveCamera, PlaneGeometry,
  Raycaster, Scene, ShadowMaterial, Vector2, Vector3, WebGLRenderer,
  type MeshStandardMaterial, type Object3D,
} from "three";
import { OrbitControls } from "three/addons/controls/OrbitControls.js";

import { airframe, EXPLODE, PART_IDS, PART_NODES, type PartId } from "@/lib/airframe";
import { addEnvironment, loadAirframe, reducedMotion, viewPyramid, surviveContextLoss } from "./model";

export const VIEWS = {
  corner: [0.86, 0.5, 0.78],
  front: [1, 0.06, 0],
  side: [0, 0.06, 1],
  top: [0.001, 1, 0],
  under: [0.42, -0.72, 0.5],
} as const;
export type ViewName = keyof typeof VIEWS;

export type DroneViewer = {
  setExplode: (amount: number) => void;
  setPart: (part: PartId | null) => void;
  setPyramid: (on: boolean) => void;
  setView: (view: ViewName) => void;
  dispose: () => void;
};

const GROUND_Y = airframe.camera.ground_z_m;
const LENS_Y = airframe.camera.lens_z_m;
const HOME = new Vector3(0, -0.09, 0);
const RADIUS = 0.43; // metres kept in view around HOME

export async function createDroneViewer(
  host: HTMLElement,
  onPick: (part: PartId | null) => void,
): Promise<DroneViewer> {
  const { root, nodes } = await loadAirframe();
  const still = reducedMotion();

  const renderer = new WebGLRenderer({ antialias: true, alpha: true });
  renderer.toneMapping = NeutralToneMapping;
  renderer.toneMappingExposure = 1.0;
  renderer.shadowMap.enabled = true;
  const canvas = renderer.domElement;
  host.appendChild(canvas);

  const scene = new Scene();
  addEnvironment(renderer, scene, 0.75);
  const sun = new DirectionalLight(0xffffff, 2.6);
  sun.position.set(0.9, 2.2, 1.1);
  sun.castShadow = true;
  sun.shadow.mapSize.set(2048, 2048);
  sun.shadow.radius = 5;
  sun.shadow.normalBias = 0.002;
  Object.assign(sun.shadow.camera, { left: -0.9, right: 0.9, top: 0.9, bottom: -0.9, near: 0.5, far: 4.5 });
  scene.add(sun);

  const floor = new Mesh(new PlaneGeometry(8, 8), new ShadowMaterial({ opacity: 0.2 }));
  floor.rotation.x = -Math.PI / 2;
  floor.position.y = GROUND_Y;
  floor.receiveShadow = true;
  scene.add(floor);

  const craft = new Group();
  craft.add(root);
  const pyramid = viewPyramid(LENS_Y - GROUND_Y - 0.001);
  pyramid.position.y = LENS_Y;
  pyramid.visible = false;
  scene.add(craft, pyramid);

  const rest = new Map([...nodes].map(([name, n]) => [name, n.position.clone()]));
  const partOf = new Map<Object3D, PartId>();
  for (const id of PART_IDS) for (const name of PART_NODES[id]) {
    const node = nodes.get(name);
    if (node) partOf.set(node, id);
  }

  const camera = new PerspectiveCamera(30, 1, 0.02, 20);
  const controls = new OrbitControls(camera, canvas);
  controls.enablePan = false;
  controls.enableZoom = false; // the page scrolls; the wheel must not be taken from it
  controls.enableDamping = !still;
  controls.dampingFactor = 0.08;
  controls.autoRotate = !still;
  controls.autoRotateSpeed = 0.7;
  controls.target.copy(HOME);
  canvas.style.touchAction = "pan-y"; // sideways drag turns the model, up and down scrolls

  const distanceFor = (r: number) => {
    const half = (camera.fov * Math.PI) / 360;
    return (r * 1.04) / Math.sin(Math.min(half, Math.atan(Math.tan(half) * camera.aspect)));
  };

  let explode = 0, explodeTo = 0;
  let part: PartId | null = null;
  let radius = RADIUS, radiusTo = RADIUS;
  const target = HOME.clone();
  let direction: Vector3 | null = null; // set while flying to a preset view
  let dirty = true, visible = true, frame = 0, last = 0;

  camera.position.copy(HOME).addScaledVector(new Vector3(...VIEWS.corner).normalize(), 2.4);

  function place() {
    for (const [name, node] of nodes) {
      const by = EXPLODE[name];
      const from = rest.get(name)!;
      node.position.copy(from);
      if (by) node.position.addScaledVector(new Vector3(...by), explode);
    }
    craft.position.y = explode * 0.12;
    pyramid.position.y = LENS_Y;
    (floor.material as ShadowMaterial).opacity = 0.2 * (1 - explode * 0.6);
  }

  function aim() {
    if (!part) {
      target.copy(HOME);
      radiusTo = RADIUS * (1 + explodeTo * 0.28);
      return;
    }
    const now = explode;
    explode = explodeTo;
    place();
    craft.updateMatrixWorld(true);
    const box = new Box3();
    for (const name of PART_NODES[part]) box.expandByObject(nodes.get(name)!);
    explode = now;
    place();
    box.getCenter(target);
    radiusTo = Math.min(RADIUS, Math.max(0.17, box.getSize(new Vector3()).length() * 0.72));
  }

  function fade() {
    for (const [name, node] of nodes) {
      const on = !part || PART_NODES[part].includes(name);
      node.traverse((o) => {
        if (!(o instanceof Mesh)) return;
        const m = o.material as MeshStandardMaterial;
        m.transparent = !on;
        m.opacity = on ? 1 : 0.1;
        m.depthWrite = on;
        o.castShadow = on;
        m.needsUpdate = true;
      });
    }
  }

  function tick(ms: number) {
    frame = requestAnimationFrame(tick);
    const dt = Math.min(0.05, (ms - last) / 1000);
    last = ms;
    const k = still ? 1 : 1 - Math.exp(-dt * 7);
    if (Math.abs(explodeTo - explode) > 1e-4) {
      explode += (explodeTo - explode) * k;
      place();
      dirty = true;
    }
    const offset = camera.position.clone().sub(controls.target);
    if (direction) {
      const aimed = offset.clone().normalize().lerp(direction, k).normalize();
      if (aimed.distanceTo(direction) < 0.004) direction = null;
      offset.copy(aimed);
      dirty = true;
    }
    if (controls.target.distanceTo(target) > 1e-4 || Math.abs(radiusTo - radius) > 1e-4) {
      controls.target.lerp(target, k);
      radius += (radiusTo - radius) * k;
      dirty = true;
    }
    camera.position.copy(controls.target).addScaledVector(offset.normalize(), distanceFor(radius));
    if (controls.update(dt) || dirty) {
      renderer.render(scene, camera);
      dirty = false;
    }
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
    if (on) {
      last = performance.now();
      frame = requestAnimationFrame(tick);
    }
  };
  const seen = new IntersectionObserver(([e]) => {
    if (e.isIntersecting !== visible) run((visible = e.isIntersecting));
  });
  seen.observe(host);

  const stopTurning = () => {
    controls.autoRotate = false;
    direction = null;
  };
  controls.addEventListener("start", stopTurning);

  // A tap picks a part; a drag does not.
  const down = new Vector2();
  const ray = new Raycaster();
  const onDown = (e: PointerEvent) => void down.set(e.clientX, e.clientY);
  const onUp = (e: PointerEvent) => {
    if (down.distanceTo(new Vector2(e.clientX, e.clientY)) > 5) return;
    const r = canvas.getBoundingClientRect();
    ray.setFromCamera(
      new Vector2(((e.clientX - r.left) / r.width) * 2 - 1, 1 - ((e.clientY - r.top) / r.height) * 2),
      camera,
    );
    let hit: Object3D | null = ray.intersectObject(craft, true)[0]?.object ?? null;
    while (hit && !partOf.has(hit)) hit = hit.parent;
    onPick(hit ? partOf.get(hit)! : null);
  };
  canvas.addEventListener("pointerdown", onDown);
  canvas.addEventListener("pointerup", onUp);

  place();
  run(true);

  surviveContextLoss(host, renderer, () => {
    dirty = true;
  });

  return {
    setExplode(amount) {
      explodeTo = amount;
      aim();
    },
    setPart(next) {
      if (next === part) return;
      part = next;
      if (next) controls.autoRotate = false;
      fade();
      aim();
      dirty = true;
    },
    setPyramid(on) {
      pyramid.visible = on;
      dirty = true;
    },
    setView(view) {
      stopTurning();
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
