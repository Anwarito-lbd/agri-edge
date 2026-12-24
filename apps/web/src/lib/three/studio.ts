import {
  BackSide, BoxGeometry, Color, HalfFloatType, MaxEquation, Mesh, MeshBasicMaterial, MeshPhysicalMaterial,
  OrthographicCamera, PlaneGeometry, Scene, ShaderMaterial, WebGLRenderTarget,
  type MeshStandardMaterial, type Object3D, type WebGLRenderer,
} from "three";
import { HorizontalBlurShader } from "three/addons/shaders/HorizontalBlurShader.js";
import { VerticalBlurShader } from "three/addons/shaders/VerticalBlurShader.js";

/**
 * The room a product photographer would build: a big soft light overhead, a long strip on each
 * side for the edges of the dark tubes, and a pale floor. Only reflections come from it.
 */
export function studioRoom(): Scene {
  const room = new Scene();
  const box = new BoxGeometry();
  const add = (size: [number, number, number], at: [number, number, number], light: number, tint = 0xffffff, inside = false) => {
    const m = new Mesh(box, new MeshBasicMaterial({ color: new Color(tint).multiplyScalar(light), side: inside ? BackSide : undefined }));
    m.scale.set(...size);
    m.position.set(...at);
    room.add(m);
  };
  add([12, 8, 12], [0, 2, 0], 0.34, 0xe6ecdf, true); // walls
  add([12, 0.1, 12], [0, -1.9, 0], 0.62, 0xeaf0e3); // floor
  add([5, 0.1, 3.4], [0.6, 5.4, 0.4], 9); // soft light overhead
  add([0.1, 3.2, 1], [-5.6, 2.4, -2.4], 13); // strips
  add([1, 3.2, 0.1], [2.6, 2.4, -5.6], 10);
  add([0.1, 1.4, 3.4], [5.6, 1.4, 1.6], 4, 0xfff3da);
  return room;
}

/** Surface finish by the material names in the model: resin over carbon, a wrapped battery, a painted shell. */
const FINISH: Record<string, { coat: number; coatRough: number; rough: number; tint?: number }> = {
  carbon: { coat: 0.85, coatRough: 0.22, rough: 0.5, tint: 0x1d2024 },
  navy: { coat: 0.35, coatRough: 0.3, rough: 0.48, tint: 0x1a4576 },
  yellow: { coat: 0.4, coatRough: 0.25, rough: 0.6, tint: 0xf0b800 },
  shell: { coat: 0.3, coatRough: 0.35, rough: 0.5 },
  glass: { coat: 1, coatRough: 0.02, rough: 0.08 },
};

export function finishMaterials(root: Object3D) {
  root.traverse((o) => {
    if (!(o instanceof Mesh)) return;
    const from = o.material as MeshStandardMaterial;
    const f = FINISH[from.name];
    if (!f) return;
    const m = new MeshPhysicalMaterial({
      name: from.name, color: from.color, metalness: from.metalness, side: from.side,
      roughness: f.rough, clearcoat: f.coat, clearcoatRoughness: f.coatRough,
    });
    if (f.tint) m.color.set(f.tint);
    from.dispose();
    o.material = m;
  });
}

/** How high above the floor something can be and still darken it. */
const REACH = 0.5;
const SIDE = 1.7;

/**
 * The soft dark patch where the aircraft meets the floor. The model is drawn from below, darker the
 * nearer it is, then blurred. It is redone only when a part has moved, not on every frame.
 */
export function contactShadow(floorY: number, tint: number, opacity: number) {
  const target = () => new WebGLRenderTarget(512, 512, { type: HalfFloatType });
  const a = target(), b = target();
  const camera = new OrthographicCamera(-SIDE / 2, SIDE / 2, SIDE / 2, -SIDE / 2, 0, REACH + 0.6);
  camera.position.y = floorY;
  camera.rotation.x = Math.PI / 2; // looking up
  camera.updateMatrixWorld();
  const dark = new ShaderMaterial({
    uniforms: { floor: { value: floorY } },
    vertexShader: "uniform float floor; varying float h; void main(){ vec4 w = modelMatrix * vec4(position, 1.); h = w.y - floor; gl_Position = projectionMatrix * viewMatrix * w; }",
    fragmentShader: `varying float h; void main(){ float k = clamp(1. - h / ${REACH.toFixed(2)}, 0., 1.); gl_FragColor = vec4(0., 0., 0., k * k); }`,
    blending: 5, blendEquation: MaxEquation, depthTest: false, depthWrite: false, side: 2, transparent: true,
  });
  const quad = new Mesh(new PlaneGeometry(2, 2));
  const flat = new Scene().add(quad);
  const lens = new OrthographicCamera(-1, 1, 1, -1, 0, 1);
  const blurs = [HorizontalBlurShader, VerticalBlurShader].map((s) => new ShaderMaterial({
    uniforms: { tDiffuse: { value: null }, h: { value: 0 }, v: { value: 0 } },
    vertexShader: s.vertexShader, fragmentShader: s.fragmentShader, depthTest: false, depthWrite: false,
  }));
  // The camera below sees the floor mirrored, so the picture is laid down with the same mirror.
  const floor = new Mesh(new PlaneGeometry(SIDE, SIDE), new ShaderMaterial({
    uniforms: { map: { value: a.texture }, tint: { value: new Color(tint) }, opacity: { value: opacity } },
    vertexShader: `varying vec2 at; void main(){ at = vec2(position.x, -position.y) / ${SIDE.toFixed(2)} + .5; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.); }`,
    fragmentShader: "uniform sampler2D map; uniform vec3 tint; uniform float opacity; varying vec2 at; void main(){ gl_FragColor = vec4(tint, texture2D(map, at).a * opacity);\n#include <colorspace_fragment>\n}",
    transparent: true, depthWrite: false,
  }));
  floor.rotation.x = -Math.PI / 2;
  floor.position.y = floorY + 0.0005;

  return {
    floor,
    /** `hide` is everything in the scene that casts no contact shadow. */
    update(renderer: WebGLRenderer, scene: Scene, hide: Object3D[]) {
      const was = hide.map((o) => o.visible);
      const shadows = renderer.shadowMap.autoUpdate;
      hide.forEach((o) => (o.visible = false));
      renderer.shadowMap.autoUpdate = false;
      scene.overrideMaterial = dark;
      renderer.setClearAlpha(0);
      renderer.setRenderTarget(a);
      renderer.clear();
      renderer.render(scene, camera);
      scene.overrideMaterial = null;
      for (const spread of [3.2, 1.3]) {
        for (const [i, from, to] of [[0, a, b], [1, b, a]] as const) {
          quad.material = blurs[i];
          blurs[i].uniforms.tDiffuse.value = from.texture;
          blurs[i].uniforms[i ? "v" : "h"].value = spread / 256;
          renderer.setRenderTarget(to);
          renderer.clear();
          renderer.render(flat, lens);
        }
      }
      renderer.setRenderTarget(null);
      renderer.shadowMap.autoUpdate = shadows;
      hide.forEach((o, i) => (o.visible = was[i]));
    },
    dispose() {
      a.dispose();
      b.dispose();
    },
  };
}
