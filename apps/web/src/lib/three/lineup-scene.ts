import {
  BoxGeometry, CanvasTexture, CylinderGeometry, DirectionalLight, DoubleSide, Group, HemisphereLight,
  MathUtils, Mesh, MeshBasicMaterial, MeshLambertMaterial, PlaneGeometry, Raycaster, SRGBColorSpace,
  TorusGeometry, Vector2, Vector3,
} from "three";

import { addEnvironment, CANOLA } from "./model";
import { googlyEyes, plant, SUSPECTS } from "./plants";
import { createStage } from "./stage";

/**
 * The line-up: five weeds and one innocent canola plant against a height chart. The chosen
 * one steps forward; the others look at it, or at the visitor's pointer.
 */
export type LineupScene = { choose: (index: number) => void; dispose: () => void };

const GAP = 0.98;
const X = (i: number) => (i - (SUSPECTS.length - 1) / 2) * GAP;
const WALL = 0xdce9f4, NAVY = "#173D68";
const { lerp, damp, degToRad } = MathUtils;

function label(draw: (c: CanvasRenderingContext2D, w: number, h: number) => void, w: number, h: number) {
  const canvas = document.createElement("canvas");
  canvas.width = w;
  canvas.height = h;
  draw(canvas.getContext("2d")!, w, h);
  const map = new CanvasTexture(canvas);
  map.colorSpace = SRGBColorSpace;
  map.anisotropy = 4;
  return new MeshBasicMaterial({ map, transparent: true, depthWrite: false });
}
const text = (value: string, color: string, font: string, w: number, h: number) =>
  label((c) => {
    c.font = font;
    c.fillStyle = color;
    c.textAlign = "center";
    c.textBaseline = "middle";
    c.fillText(value, w / 2, h / 2 + 4);
  }, w, h);

export async function createLineupScene(host: HTMLElement, onChoose: (index: number) => void): Promise<LineupScene> {
  let chosen = 0, narrow = false, distance = 9, panX = 0;
  const stage = createStage(host, { fov: 24, frame, draw });
  const { scene, camera, renderer, still } = stage;
  const canvas = renderer.domElement;
  addEnvironment(renderer, scene, 0.35);
  scene.add(new HemisphereLight(0xf4f9ff, 0x8a7a62, 1.2));
  const sun = new DirectionalLight(0xfff2dc, 1.9);
  sun.position.set(-3.5, 5.5, 6);
  sun.castShadow = true;
  sun.shadow.mapSize.set(2048, 2048);
  sun.shadow.normalBias = 0.02;
  Object.assign(sun.shadow.camera, { left: -5, right: 5, top: 4, bottom: -3, near: 1, far: 16 });
  scene.add(sun);

  // Wall with a height chart, and the floor.
  const wall = new Mesh(new PlaneGeometry(40, 9), new MeshLambertMaterial({ color: WALL }));
  wall.position.set(0, 4, -0.75);
  wall.receiveShadow = true;
  const floor = new Mesh(new PlaneGeometry(40, 9), new MeshLambertMaterial({ color: 0xb79a72 }));
  floor.rotation.x = -Math.PI / 2;
  floor.position.z = 3.7;
  floor.receiveShadow = true;
  scene.add(wall, floor);
  const line = new MeshBasicMaterial({ color: 0x7f9fc0 });
  const POT = 0.3;
  for (let cm = 0; cm <= 200; cm += 25) {
    const strong = cm % 50 === 0;
    const bar = new Mesh(new BoxGeometry(40, strong ? 0.014 : 0.006, 0.005), line);
    bar.position.set(0, POT + cm / 100, -0.74);
    scene.add(bar);
    if (!strong || !cm) continue;
    const m = text(`${cm} cm`, NAVY, "700 44px Archivo, Arial, sans-serif", 200, 64);
    // At the two ends, where no plant stands in front. A phone sees one end at a time.
    for (const side of [-1, 1]) {
      const tag = new Mesh(new PlaneGeometry(0.36, 0.115), m);
      tag.position.set(side * (X(SUSPECTS.length - 1) + 0.78), POT + cm / 100 + 0.1, -0.7);
      scene.add(tag);
    }
  }

  const potMat = new MeshLambertMaterial({ color: 0x20262c });
  const potShape = new CylinderGeometry(0.2, 0.15, POT, 24).translate(0, POT / 2, 0);
  const rim = new TorusGeometry(0.2, 0.018, 8, 28).rotateX(Math.PI / 2).translate(0, POT, 0);
  const soil = new CylinderGeometry(0.185, 0.185, 0.02, 24).translate(0, POT - 0.005, 0);
  const soilMat = new MeshLambertMaterial({ color: 0x5a4330 });
  const leafMat = new MeshLambertMaterial({ vertexColors: true, side: DoubleSide });
  const suspects = SUSPECTS.map((kind, i) => {
    const { geometry, height, face } = plant(kind);
    const g = new Group();
    g.position.x = X(i);
    const body = new Mesh(geometry, leafMat);
    body.position.y = POT - 0.02;
    const pot = new Mesh(potShape, potMat);
    for (const m of [body, pot]) m.castShadow = m.receiveShadow = true;
    const number = new Mesh(new PlaneGeometry(0.2, 0.2), text(String(i + 1), "#F5C400", "800 92px Archivo, Arial, sans-serif", 128, 128));
    number.position.set(0, POT * 0.5, 0.186);
    number.rotation.x = 0.16;
    const eyes = googlyEyes(kind === "horseweed" || kind === "waterhemp" ? 0.075 : 0.085);
    eyes.group.position.set(0, POT + face, kind === "kochia" ? 0.4 : 0.12);
    // Anything on the plant can be clicked, including the gaps between leaves.
    const target = new Mesh(new BoxGeometry(GAP * 0.92, height + POT, 0.7).translate(0, (height + POT) / 2, 0), new MeshBasicMaterial({ visible: false }));
    target.userData.index = i;
    g.add(body, pot, new Mesh(rim, potMat), new Mesh(soil, soilMat), number, eyes.group, target);
    if (kind === "canola") {
      const halo = new Mesh(new TorusGeometry(0.15, 0.014, 8, 36).rotateX(Math.PI / 2 - 0.25), new MeshBasicMaterial({ color: CANOLA }));
      halo.position.y = POT + height + 0.16;
      g.add(halo);
    }
    scene.add(g);
    return { g, body, eyes, target, height, step: 0, hop: 0 };
  });

  // Yellow tape on the floor where the chosen one stands.
  const tape = new Mesh(new BoxGeometry(GAP * 0.6, 0.008, 0.05), new MeshBasicMaterial({ color: CANOLA }));
  scene.add(tape);

  function frame(w: number, h: number) {
    narrow = w < 700;
    // Six across on a wide screen; on a phone, the chosen one and a neighbour on each side.
    const width = narrow ? GAP * 2.5 : GAP * SUSPECTS.length + 1.05;
    const tall = 2.75;
    const half = Math.tan(degToRad(camera.fov / 2));
    distance = Math.max(width / (2 * half * (w / h)), tall / (2 * half));
    if (narrow) panX = X(chosen);
  }

  const pointer = new Vector2();
  let pointing = false;
  const ray = new Raycaster();
  const gaze = new Vector3(0, 1, 6), wish = new Vector3();
  function draw(dt: number, clock: number) {
    const near = (a: number, b: number, speed: number) => (still ? b : damp(a, b, speed, dt));
    panX = near(panX, narrow ? X(chosen) : 0, 5);
    camera.position.set(panX, 1.45, distance);
    camera.lookAt(panX, 1.14, 0);
    tape.position.set(X(chosen), 0.006, 1.02);
    const star = suspects[chosen];
    if (pointing) {
      ray.setFromCamera(pointer, camera);
      const s = (1.6 - ray.ray.origin.z) / ray.ray.direction.z;
      wish.copy(ray.ray.origin).addScaledVector(ray.ray.direction, s);
    } else wish.set(star.g.position.x, 0.3 + star.height * 0.6, 0.75);
    gaze.set(near(gaze.x, wish.x, 7), near(gaze.y, wish.y, 7), near(gaze.z, wish.z, 7));
    suspects.forEach((s, i) => {
      const on = i === chosen;
      s.step = near(s.step, on ? 0.62 : 0, 7);
      s.hop = Math.max(0, s.hop - dt * 2.2);
      s.g.position.z = s.step;
      s.g.position.y = Math.abs(Math.sin(s.hop * Math.PI * 2)) * 0.1 * s.hop;
      s.body.rotation.z = Math.sin(clock * 1.3 + i * 1.7) * 0.012;
      // The chosen one looks at you; it knows it has been spotted.
      if (on && !pointing) s.eyes.look(wish.copy(camera.position));
      else s.eyes.look(gaze);
      // A blink now and then.
      const blink = !still && Math.sin(clock * 1.1 + i * 2.1) > 0.992;
      s.eyes.group.scale.y = lerp(s.eyes.group.scale.y, blink ? 0.12 : 1, still ? 1 : 0.5);
    });
  }

  const aim = (e: PointerEvent) => {
    const r = canvas.getBoundingClientRect();
    pointer.set(((e.clientX - r.left) / r.width) * 2 - 1, 1 - ((e.clientY - r.top) / r.height) * 2);
  };
  const hit = () => {
    ray.setFromCamera(pointer, camera);
    return ray.intersectObjects(suspects.map((s) => s.target))[0]?.object.userData.index as number | undefined;
  };
  const move = (e: PointerEvent) => {
    if (e.pointerType === "touch") return;
    aim(e);
    pointing = true;
    canvas.style.cursor = hit() === undefined ? "" : "pointer";
    stage.wake(2);
  };
  const leave = () => {
    pointing = false;
    stage.wake(2);
  };
  const click = (e: MouseEvent) => {
    aim(e as PointerEvent);
    const i = hit();
    if (i !== undefined) onChoose(i);
  };
  canvas.addEventListener("pointermove", move);
  canvas.addEventListener("pointerleave", leave);
  canvas.addEventListener("click", click);

  return {
    choose(index) {
      if (index !== chosen && !still) suspects[index].hop = 1;
      chosen = index;
      stage.wake();
    },
    dispose: stage.dispose,
  };
}
