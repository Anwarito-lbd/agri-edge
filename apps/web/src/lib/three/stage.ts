import { PCFShadowMap, PerspectiveCamera, Scene, WebGLRenderer } from "three";

import { reducedMotion, surviveContextLoss } from "./model";

/**
 * The plumbing two of the homepage scenes share: a transparent canvas that follows its
 * host's size and draws only while there is something to see. `wake` keeps it moving for a
 * few seconds, under the five after which moving content would need its own pause button.
 * With reduced motion it draws single frames and never moves by itself.
 */
export function createStage(host: HTMLElement, opts: {
  fov: number;
  frame: (width: number, height: number) => void;
  draw: (dt: number, clock: number) => void;
}) {
  const still = reducedMotion();
  const renderer = new WebGLRenderer({ antialias: true, alpha: true });
  renderer.shadowMap.enabled = true;
  renderer.shadowMap.type = PCFShadowMap;
  host.appendChild(renderer.domElement);
  const scene = new Scene();
  const camera = new PerspectiveCamera(opts.fov, 1, 0.1, 200);
  let raf = 0, last = 0, until = 0, clock = 0, visible = false, sized = false;

  const render = (dt: number) => {
    clock += dt;
    opts.draw(dt, clock);
    renderer.render(scene, camera);
  };
  const tick = (ms: number) => {
    raf = 0;
    render(Math.min(0.05, (ms - last) / 1000));
    last = ms;
    if (visible && ms < until) raf = requestAnimationFrame(tick);
  };
  /** Redraw, and carry on for `seconds`. */
  const wake = (seconds = 4) => {
    if (!sized) return;
    until = still ? 0 : Math.max(until, performance.now() + seconds * 1000);
    if (raf || !visible) return;
    last = performance.now();
    raf = requestAnimationFrame(tick);
  };

  const resize = new ResizeObserver(() => {
    const { clientWidth: w, clientHeight: h } = host;
    if (!w || !h) return;
    sized = true;
    renderer.setPixelRatio(Math.min(window.devicePixelRatio, 1.75));
    renderer.setSize(w, h);
    camera.aspect = w / h;
    opts.frame(w, h);
    camera.updateProjectionMatrix();
    render(0);
  });
  resize.observe(host);
  // On the next frame: the scene rebuilds its reflections in between.
  surviveContextLoss(host, renderer, () => requestAnimationFrame(() => render(0)));
  const seen = new IntersectionObserver(([e]) => {
    visible = e.isIntersecting;
    if (visible) wake();
  });
  seen.observe(host);

  return {
    scene, camera, renderer, still, wake,
    dispose() {
      cancelAnimationFrame(raf);
      resize.disconnect();
      seen.disconnect();
      scene.environment?.dispose();
      renderer.dispose();
      renderer.forceContextLoss();
      renderer.domElement.remove();
    },
  };
}
