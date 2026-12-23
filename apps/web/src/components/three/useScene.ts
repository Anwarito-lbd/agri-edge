"use client";

import { useEffect, useRef, useState } from "react";

/**
 * Start a 3D scene when its host comes near the screen, and end it when the page goes.
 * If WebGL or the download fails, `ready` stays false and the still picture remains.
 * `load` must be a stable function.
 */
export function useScene<T extends { dispose: () => void }>(load: (host: HTMLElement) => Promise<T>) {
  const host = useRef<HTMLDivElement>(null);
  const scene = useRef<T | null>(null);
  const [ready, setReady] = useState(false);

  useEffect(() => {
    const el = host.current!;
    let gone = false;
    const near = new IntersectionObserver(([e]) => {
      if (!e.isIntersecting) return;
      near.disconnect();
      load(el).then((s) => {
        if (gone) return s.dispose();
        scene.current = s;
        setReady(true);
      }).catch(() => undefined);
    }, { rootMargin: "900px 0px" });
    near.observe(el);
    return () => {
      gone = true;
      near.disconnect();
      scene.current?.dispose();
      scene.current = null;
    };
  }, [load]);

  return { host, scene, ready };
}
