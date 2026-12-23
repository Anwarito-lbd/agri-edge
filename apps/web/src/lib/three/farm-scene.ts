import {
  BoxGeometry, CapsuleGeometry, Color, ConeGeometry, CylinderGeometry, DirectionalLight, DoubleSide,
  Group, HemisphereLight, IcosahedronGeometry, InstancedMesh, MathUtils, Matrix4, Mesh, MeshBasicMaterial,
  MeshLambertMaterial, PlaneGeometry, Quaternion, RingGeometry, SphereGeometry, TorusGeometry, Vector3,
  type BufferGeometry, type Object3D,
} from "three";
import { mergeGeometries } from "three/addons/utils/BufferGeometryUtils.js";

import { airframe } from "@/lib/airframe";
import { addEnvironment, CANOLA, loadAirframe, propellers, viewPyramid } from "./model";
import { googlyEyes, painted, random, seedling } from "./plants";
import { createStage } from "./stage";

/**
 * A toy farm that plays out one job as the visitor scrolls: 0-1 plan the flight, 1-2 fly it,
 * 2-3 see the finds on the map, 3-4 a person walks over and decides.
 * Colours carry the meaning the page gives them: yellow is what the camera finds, red the
 * weeds, green the crop, sky blue the ground already covered, navy a person's decision.
 */
export type FarmScene = { goTo: (progress: number) => void; dispose: () => void };

const RED = 0x8a3d3a, NAVY = 0x173d68, SKY = 0x6fb4e6, SOIL = 0x6d5339;
const X0 = -3.6, X1 = 8, Z = 4.65; // the field
const PASSES = 5;
const LENS = 1.5; // lens height
const SCALE = 2.7;
const PAD = new Vector3(-6.5, 0, 3.6);

const { smoothstep, lerp, clamp, degToRad } = MathUtils;

/** A line on the ground that can be drawn part of the way. */
function ribbon(points: Vector3[], width: number, color: number, y: number) {
  const group = new Group();
  const lengths = points.slice(1).map((p, i) => p.distanceTo(points[i]));
  const total = lengths.reduce((a, b) => a + b, 0);
  const mat = new MeshBasicMaterial({ color });
  const bars = lengths.map((length, i) => {
    const bar = new Mesh(new BoxGeometry(1, 0.03, width).translate(0.5, 0, 0), mat);
    const [a, b] = [points[i], points[i + 1]];
    bar.position.set(a.x, y, a.z);
    bar.rotation.y = -Math.atan2(b.z - a.z, b.x - a.x);
    group.add(bar);
    return { bar, length };
  });
  return {
    group, total,
    draw(part: number) {
      let left = part * total;
      for (const { bar, length } of bars) {
        const l = clamp(left, 0, length);
        bar.visible = l > 0.001;
        bar.scale.x = Math.max(l, 0.001);
        left -= length;
      }
    },
    at(part: number, out: Vector3) {
      let left = clamp(part, 0, 1) * total;
      for (let i = 0; i < lengths.length; i++) {
        if (left <= lengths[i] || i === lengths.length - 1) return out.lerpVectors(points[i], points[i + 1], left / lengths[i]);
        left -= lengths[i];
      }
      return out;
    },
  };
}

const toy = (parts: BufferGeometry[]) => {
  const m = new Mesh(mergeGeometries(parts), new MeshLambertMaterial({ vertexColors: true }));
  m.castShadow = true;
  m.receiveShadow = true;
  return m;
};
const box = (w: number, h: number, d: number, x: number, y: number, z: number, c: number) =>
  painted(new BoxGeometry(w, h, d).translate(x, y, z), c);
/** A gable roof: a three-sided prism. */
const roof = (w: number, h: number, d: number, y: number, c: number) =>
  painted(new CylinderGeometry(1, 1, 1, 3).rotateX(-Math.PI / 2).translate(0, 0.5, 0).scale(w / 1.732, h / 1.5, d).translate(0, y, 0), c);

function sheepToy() {
  const g = new Group();
  const wool: BufferGeometry[] = [];
  const rand = random(5);
  for (let i = 0; i < 16; i++) {
    const y = 1 - (2 * (i + 0.5)) / 16, r = Math.sqrt(1 - y * y), a = i * 2.4;
    wool.push(painted(new IcosahedronGeometry(0.17 + rand() * 0.04, 1).translate(Math.cos(a) * r * 0.27, 0.46 + y * 0.17, Math.sin(a) * r * 0.18), 0xf4f1e8));
  }
  for (const [x, z] of [[0.16, 0.11], [0.16, -0.11], [-0.18, 0.11], [-0.18, -0.11]]) wool.push(box(0.07, 0.26, 0.07, x, 0.13, z, 0x2b2b2b));
  g.add(toy(wool));
  const head = new Group();
  head.position.set(0.45, 0.62, 0);
  head.add(toy([
    painted(new SphereGeometry(0.14, 12, 10).scale(1.25, 1, 0.9), 0x2f2c2a),
    painted(new SphereGeometry(0.07, 8, 6).scale(0.7, 0.5, 1.8).translate(-0.05, 0.07, 0), 0x2f2c2a),
  ]));
  const eyes = googlyEyes(0.06);
  eyes.group.position.set(0.1, 0.08, 0);
  eyes.group.rotation.y = Math.PI / 2;
  head.add(eyes.group);
  g.add(head);
  return { g, head, eyes };
}

function goose() {
  return toy([
    painted(new SphereGeometry(0.2, 12, 10).scale(1.5, 0.8, 0.85).translate(0, 0.16, 0), 0x8a7a66),
    painted(new SphereGeometry(0.1, 8, 6).translate(-0.26, 0.2, 0), 0xf2efe6),
    painted(new CylinderGeometry(0.04, 0.055, 0.42, 8).rotateZ(-0.18).translate(0.26, 0.42, 0), 0x1d1d1f),
    painted(new SphereGeometry(0.075, 10, 8).scale(1.3, 1, 1).translate(0.32, 0.65, 0), 0x1d1d1f),
    painted(new SphereGeometry(0.05, 8, 6).scale(0.7, 1, 1.7).translate(0.29, 0.62, 0), 0xf2efe6),
    painted(new ConeGeometry(0.03, 0.12, 6).rotateZ(-Math.PI / 2).translate(0.45, 0.64, 0), 0x1d1d1f),
  ]);
}

function farmerToy() {
  const g = new Group();
  const legs = [-1, 1].map((side) => {
    const leg = new Group();
    leg.position.set(0, 0.42, side * 0.09);
    leg.add(toy([box(0.13, 0.42, 0.13, 0, -0.2, 0, 0x2f5b8f), box(0.2, 0.09, 0.14, 0.03, -0.38, 0, 0x3a2a1d)]));
    g.add(leg);
    return leg;
  });
  g.add(toy([
    painted(new CapsuleGeometry(0.17, 0.26, 4, 10).translate(0, 0.66, 0), 0xb23a3a),
    box(0.2, 0.3, 0.28, 0.04, 0.6, 0, 0x2f5b8f),
    painted(new SphereGeometry(0.15, 14, 12).translate(0, 1.04, 0), 0xc98e67),
    painted(new SphereGeometry(0.158, 14, 8, 0, Math.PI * 2, 0, Math.PI / 2).translate(0, 1.07, 0), CANOLA),
    painted(new CylinderGeometry(0.13, 0.13, 0.025, 14).translate(0.12, 1.08, 0), CANOLA),
    painted(new CapsuleGeometry(0.05, 0.3, 3, 8).rotateZ(0.5).translate(0.1, 0.68, 0.2), 0xb23a3a),
    painted(new CapsuleGeometry(0.05, 0.3, 3, 8).rotateZ(0.9).translate(0.14, 0.7, -0.2), 0xb23a3a),
    box(0.03, 0.2, 0.28, 0.33, 0.78, 0, 0x15202b), // a tablet, with the map on it
    box(0.032, 0.16, 0.24, 0.328, 0.78, 0, 0xc4def3),
  ]));
  return { g, legs };
}

export async function createFarmScene(host: HTMLElement): Promise<FarmScene> {
  const { root, nodes } = await loadAirframe();
  const rand = random(21);
  let progress = 0, target = 0, fit = 1;
  const stage = createStage(host, {
    fov: 26,
    frame: (w, h) => { fit = Math.max(1, 1.3 / (w / h)); },
    draw,
  });
  const { scene, camera, renderer, still } = stage;
  addEnvironment(renderer, scene, 0.45);
  scene.add(new HemisphereLight(0xeef6ff, 0x7a6a50, 1.25));
  const sun = new DirectionalLight(0xfff0d6, 2);
  sun.position.set(-8, 15, 7);
  sun.castShadow = true;
  sun.shadow.mapSize.set(2048, 2048);
  sun.shadow.normalBias = 0.04;
  Object.assign(sun.shadow.camera, { left: -13, right: 13, top: 11, bottom: -11, near: 1, far: 40 });
  scene.add(sun);

  // A block of prairie, cut like a slice of cake: grass, black soil, clay.
  scene.add(toy([
    box(18.4, 0.22, 11, 0, -0.11, 0, 0x86a357),
    box(18.4, 0.6, 11, 0, -0.52, 0, 0x4a3726),
    box(18.4, 0.5, 11, 0, -1.07, 0, 0x8c6b48),
    box(18.4, 0.3, 11, 0, -1.47, 0, 0xb59468),
    box(X1 - X0 + 0.4, 0.05, Z * 2 + 0.4, (X0 + X1) / 2, 0.01, 0, SOIL),
  ]));

  // The crop.
  const rows = 17, along = 56;
  const crop = new InstancedMesh(new IcosahedronGeometry(0.15, 1).scale(1, 0.85, 1), new MeshLambertMaterial({ color: 0xffffff }), rows * along);
  const m4 = new Matrix4(), turn = new Quaternion(), up = new Vector3(0, 1, 0), tint = new Color();
  for (let i = 0; i < crop.count; i++) {
    const x = lerp(X0 + 0.15, X1 - 0.15, (i % along) / (along - 1)) + (rand() - 0.5) * 0.05;
    const z = lerp(-Z + 0.15, Z - 0.15, Math.floor(i / along) / (rows - 1));
    const s = 0.88 + rand() * 0.24;
    m4.compose(new Vector3(x, 0.09, z), turn.setFromAxisAngle(up, rand() * 6), new Vector3(s, s, s));
    crop.setMatrixAt(i, m4);
    crop.setColorAt(i, tint.setHSL(0.27 + rand() * 0.02, 0.45, 0.3 + rand() * 0.04));
  }
  crop.castShadow = crop.receiveShadow = true;
  scene.add(crop);

  // The yard: house, grain elevator, truck, trees, a slough with a goose on it.
  const place = (o: Object3D, x: number, z: number, angle = 0, s = 1) => {
    o.position.set(x, 0, z);
    o.rotation.y = angle;
    o.scale.setScalar(s);
    scene.add(o);
    return o;
  };
  place(toy([
    box(1.5, 0.9, 1.2, 0, 0.45, 0, 0xf4f1e8), roof(1.6, 0.8, 1.4, 1.02, 0x3a5876),
    box(0.3, 0.55, 0.04, 0.2, 0.28, 0.61, NAVY), box(0.3, 0.28, 0.04, -0.35, 0.5, 0.61, 0x9fcdf0),
    box(0.2, 0.6, 0.2, -0.45, 1.5, -0.2, 0x9b5a45),
  ]), -7.4, -0.2, 0.35);
  place(toy([
    box(1.2, 2.5, 1.2, 0, 1.25, 0, 0xb2443c), roof(1.3, 0.6, 1.3, 2.7, 0x6d2c28),
    box(0.55, 1.1, 0.75, 0, 3, 0, 0xb2443c), roof(0.65, 0.35, 0.85, 3.67, 0x6d2c28),
    box(1.1, 0.75, 1, 1.1, 0.38, 0, 0x9c3a34), box(0.05, 0.5, 0.6, 1.66, 0.27, 0, 0xf4f1e8),
  ]), -7.3, -3.7);
  place(toy([
    box(1.7, 0.32, 0.72, 0, 0.36, 0, 0x2f79b5), box(0.65, 0.36, 0.66, 0.12, 0.68, 0, 0x2f79b5),
    box(0.55, 0.24, 0.68, 0.13, 0.7, 0, 0xcfe6f7), box(0.06, 0.12, 0.66, 0.87, 0.42, 0, 0xf4f1e8),
    ...[[0.52, 0.33], [0.52, -0.33], [-0.52, 0.33], [-0.52, -0.33]].map(([x, z]) =>
      painted(new CylinderGeometry(0.19, 0.19, 0.14, 14).rotateX(Math.PI / 2).translate(x, 0.19, z), 0x20262c)),
  ]), -5.1, 1.7, 1.2);
  for (const [x, z, s] of [[-8.6, -2, 1], [-8.4, 1.6, 0.85], [-8.7, 2.5, 1.1], [-5.6, -4.8, 0.95], [-4.7, -4.9, 0.7]]) {
    place(toy([
      box(0.14, 0.4, 0.14, 0, 0.2, 0, 0x5a4330),
      ...[0, 1, 2].map((i) => painted(new ConeGeometry(0.55 - i * 0.13, 0.8, 9).translate(0, 0.65 + i * 0.42, 0), [0x3e6b4a, 0x477751, 0x4d8058][i])),
    ]), x, z, x, s);
  }
  const water = new Mesh(new CylinderGeometry(0.95, 0.95, 0.03, 28).scale(1, 1, 0.7), new MeshLambertMaterial({ color: 0x7fb9de }));
  place(water, -5.2, -2.6, 0.4);
  water.position.y = 0.01;
  water.receiveShadow = true;
  const bird = place(goose(), -5.3, -2.6, 0.5);
  const pad = place(toy([painted(new CylinderGeometry(0.95, 0.95, 0.04, 36), 0x46525e), painted(new TorusGeometry(0.72, 0.03, 6, 36).rotateX(Math.PI / 2).translate(0, 0.02, 0), 0xffffff)]), PAD.x, PAD.z);
  pad.position.y = 0.02;

  // Plan: the boundary, then the passes inside it.
  const corner = (x: number, z: number) => new Vector3(x, 0, z);
  const boundary = ribbon([corner(X0, Z), corner(X1, Z), corner(X1, -Z), corner(X0, -Z), corner(X0, Z)], 0.13, CANOLA, 0.1);
  const gap = (Z * 2) / PASSES;
  const passZ = (i: number) => Z - gap * (i + 0.5);
  const inset = 0.7;
  const route = ribbon(Array.from({ length: PASSES * 2 }, (_, i) => {
    const pass = Math.floor(i / 2);
    return corner((i % 2) === (pass % 2) ? X0 + inset : X1 - inset, passZ(pass));
  }), 0.07, 0xffffff, 0.3);
  scene.add(boundary.group, route.group);

  // Fly: each pass leaves the ground it covered tinted.
  const passLength = X1 - X0 - inset * 2;
  const covered = Array.from({ length: PASSES }, (_, i) => {
    const m = new Mesh(
      new PlaneGeometry(1, gap - 0.05).rotateX(-Math.PI / 2).translate(0.5, 0, 0),
      new MeshBasicMaterial({ color: SKY, transparent: true, opacity: 0.5, depthWrite: false }),
    );
    const right = i % 2 === 0;
    m.position.set(right ? X0 : X1, 0.3, passZ(i));
    if (!right) m.rotation.y = Math.PI;
    scene.add(m);
    return m;
  });
  const craft = new Group();
  root.scale.setScalar(SCALE);
  craft.add(root);
  scene.add(craft);
  const props = propellers(root, nodes);
  const flyY = LENS - airframe.camera.lens_z_m * SCALE;
  const standY = 0.04 - Math.min(...airframeFeet(root));
  const pyramid = viewPyramid(LENS - 0.1);
  scene.add(pyramid);

  // What there is to find: two patches of weeds, a loner, and a sheep nobody invited.
  const spots: [number, number][] = [
    [4.3, -2.7], [5, -2.2], [4.7, -3.3], [5.6, -2.9], [3.9, -2.1],
    [0.2, 2.6], [0.9, 2.1], [0.6, 3.1], [6.9, 2.9],
  ];
  const weedShape = mergeGeometries([seedling(11, 0.36, 0.2, 0.035), seedling(10, 0.3, 0.38, 0.035).rotateY(0.3), seedling(7, 0.18, 0.55, 0.03)]);
  const weedMat = new MeshLambertMaterial({ color: RED, side: DoubleSide });
  const pinShape = mergeGeometries([
    new SphereGeometry(0.24, 18, 14).translate(0, 0.72, 0), new ConeGeometry(0.19, 0.58, 18).rotateX(Math.PI).translate(0, 0.29, 0),
  ]);
  const hole = new SphereGeometry(0.1, 12, 10).translate(0, 0.92, 0);
  const foundAt = (x: number, z: number) => {
    const pass = clamp(Math.round((Z - z) / gap - 0.5), 0, PASSES - 1);
    const run = pass % 2 ? X1 - inset - x : x - X0 - inset;
    return (pass * (passLength + gap) + clamp(run, 0, passLength)) / route.total;
  };
  const target3 = (x: number, z: number, color: number, height: number) => {
    const g = new Group();
    g.position.set(x, 0.03, z);
    const pin = new Group();
    pin.add(new Mesh(pinShape, new MeshLambertMaterial({ color })), new Mesh(hole, new MeshLambertMaterial({ color: NAVY })));
    pin.children[0].castShadow = true;
    const frame = new Group();
    const mat = new MeshBasicMaterial({ color: CANOLA });
    for (const [w, d, dx, dz] of [[0.86, 0.05, 0, 0.42], [0.86, 0.05, 0, -0.42], [0.05, 0.86, 0.42, 0], [0.05, 0.86, -0.42, 0]]) {
      const b = new Mesh(new BoxGeometry(w, 0.04, d), mat);
      b.position.set(dx, height, dz);
      frame.add(b);
    }
    g.add(pin, frame);
    scene.add(g);
    return { g, pin, frame, found: foundAt(x, z), rest: height };
  };
  const weeds = spots.map(([x, z]) => {
    const t = target3(x, z, CANOLA, 0.62);
    const plant = new Mesh(weedShape, weedMat);
    plant.castShadow = true;
    const size = 0.95 + rand() * 0.35;
    plant.scale.setScalar(size);
    plant.rotation.y = rand() * 6;
    const eyes = googlyEyes(0.09);
    eyes.group.position.set(0, 0.5 * size, 0.18);
    t.g.add(plant, eyes.group);
    return { ...t, eyes, plant };
  });
  const sheep = sheepToy();
  const sheepSpot = target3(-1.9, -2, 0xffffff, 0.98);
  sheepSpot.g.add(sheep.g);
  const finds = [...weeds, sheepSpot].sort((a, b) => a.found - b.found);

  // Map: grid lines, as on a printed field map.
  const gridMat = new MeshBasicMaterial({ color: 0xffffff, transparent: true, opacity: 0, depthWrite: false });
  const grid = new Mesh(mergeGeometries([
    ...Array.from({ length: 5 }, (_, i) => new BoxGeometry(0.035, 0.01, Z * 2).translate(lerp(X0, X1, (i + 1) / 6), 0.4, 0)),
    ...Array.from({ length: 4 }, (_, i) => new BoxGeometry(X1 - X0, 0.01, 0.035).translate((X0 + X1) / 2, 0.4, lerp(-Z, Z, (i + 1) / 5))),
  ]), gridMat);
  scene.add(grid);

  // Decide: a person rings the patches worth treating. The loner is left alone.
  const rings = [[4.7, -2.65, 1.55], [0.57, 2.6, 1.12]].map(([x, z, r]) => {
    const m = new Mesh(new RingGeometry(r - 0.1, r, 56).rotateX(-Math.PI / 2), new MeshBasicMaterial({ color: NAVY }));
    m.position.set(x, 0.45, z);
    scene.add(m);
    return m;
  });
  const farmer = farmerToy();
  scene.add(farmer.g);
  const walk = [corner(-5.9, 1.4), corner(-3.9, 3.35), corner(-0.9, 3.35)];
  const steps = ribbon(walk, 0.01, NAVY, -5);

  // Camera: one view per step, held, with the move centred on the change of step.
  const VIEWS = [
    { az: -28, el: 33, d: 40, x: 0, z: 0 },
    { az: -14, el: 31, d: 38, x: 0.1, z: 0 },
    { az: 0, el: 72, d: 38, x: 0, z: 0 },
    { az: 14, el: 29, d: 38.5, x: -0.1, z: 0 },
  ];
  const mix = (key: "az" | "el" | "d" | "x" | "z") => {
    let v = VIEWS[0][key];
    for (let i = 1; i < VIEWS.length; i++) v = lerp(v, VIEWS[i][key], smoothstep(progress, i - 0.2, i + 0.25));
    return v;
  };

  const pos = new Vector3(), next = new Vector3(), look = new Vector3(), eyeTarget = new Vector3();
  function draw(dt: number, clock: number) {
    progress = still ? target : progress + (target - progress) * (1 - Math.exp(-dt * 5));
    const p = progress;

    boundary.draw(smoothstep(p, 0.02, 0.4));
    route.draw(smoothstep(p, 0.42, 0.85));
    route.group.visible = p < 2.05;

    // The aircraft: pad, route, pad.
    const t = clamp((p - 1.12) / 0.76, 0, 1);
    route.at(t, pos);
    const out = smoothstep(p, 0.96, 1.12) * (1 - smoothstep(p, 1.88, 2.1));
    craft.position.set(lerp(PAD.x, pos.x, out), lerp(standY, flyY, Math.min(1, out * 2.5)), lerp(PAD.z, pos.z, out));
    const airborne = out > 0.01;
    if (airborne) craft.position.y += Math.sin(clock * 1.7) * 0.03;
    route.at(t + 0.01, next);
    craft.rotation.z = airborne ? clamp((next.x - pos.x) * -0.5, -0.06, 0.06) : 0;
    props.running(airborne);
    if (airborne) props.spin(dt);
    pyramid.visible = out > 0.98;
    pyramid.position.set(craft.position.x, LENS, craft.position.z);
    const flown = t * route.total;
    covered.forEach((m, i) => {
      const l = clamp((flown - i * (passLength + gap)) / passLength, 0, 1) * (X1 - X0);
      m.visible = l > 0.01 && p < 2.9;
      m.scale.x = Math.max(l, 0.01);
      m.material.opacity = 0.5 * (1 - smoothstep(p, 2.1, 2.8));
    });

    finds.forEach((f, i) => {
      const hit = t >= f.found && t > 0;
      const drop = smoothstep(p, 2.15 + i * 0.045, 2.35 + i * 0.045);
      f.frame.visible = hit && drop < 0.5;
      f.pin.visible = drop > 0;
      const back = drop < 1 ? drop + Math.sin(drop * Math.PI) * 0.12 : 1;
      f.pin.position.y = lerp(5, f.rest, back);
      f.pin.scale.setScalar(1 - 0.25 * smoothstep(p, 3, 3.3));
    });
    gridMat.opacity = 0.75 * smoothstep(p, 2, 2.3) * (1 - smoothstep(p, 2.85, 3.1));

    // Then the farmer.
    const w = smoothstep(p, 3.02, 3.5);
    steps.at(w, farmer.g.position);
    steps.at(Math.min(1, w + 0.02), next);
    if (w < 0.98) farmer.g.rotation.y = -Math.atan2(next.z - farmer.g.position.z, next.x - farmer.g.position.x);
    const swing = w > 0.01 && w < 0.99 ? Math.sin(w * 42) * 0.55 : 0;
    farmer.legs[0].rotation.z = swing;
    farmer.legs[1].rotation.z = -swing;
    rings.forEach((r, i) => {
      const s = smoothstep(p, 3.5 + i * 0.12, 3.68 + i * 0.12);
      r.visible = s > 0;
      r.scale.setScalar(Math.max(s, 0.01));
    });

    // Everybody with eyes watches whoever is coming.
    if (p < 3) eyeTarget.copy(craft.position);
    else eyeTarget.copy(farmer.g.position).setY(1);
    for (const weed of weeds) weed.eyes.look(eyeTarget);
    sheep.eyes.look(eyeTarget);
    sheep.g.rotation.y = 0.6;
    sheep.head.rotation.z = Math.sin(clock * 1.4) * 0.12;
    bird.rotation.y = 0.5 + Math.sin(clock * 0.5) * 0.5;

    const [az, el, d] = [degToRad(mix("az")), degToRad(mix("el")), mix("d") * fit];
    look.set(mix("x"), 0, mix("z"));
    camera.position.set(
      look.x + Math.sin(az) * Math.cos(el) * d, Math.sin(el) * d, look.z + Math.cos(az) * Math.cos(el) * d,
    );
    camera.lookAt(look);
  }

  return {
    goTo(to) {
      // Without motion each step is one picture: its end, or mid-flight for the flying step.
      target = still ? [0.95, 1.8, 2.95, 3.95][Math.min(3, Math.floor(to))] : to;
      stage.wake();
    },
    dispose: stage.dispose,
  };
}

/** Lowest point of the aircraft, so it stands on the pad and not in it. */
function airframeFeet(root: Group) {
  const low: number[] = [];
  root.updateWorldMatrix(true, true);
  root.traverse((o) => {
    if (!(o instanceof Mesh)) return;
    o.geometry.computeBoundingBox();
    low.push(o.geometry.boundingBox.clone().applyMatrix4(o.matrixWorld).min.y);
  });
  return low;
}
