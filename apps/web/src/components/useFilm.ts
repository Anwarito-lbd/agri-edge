"use client";

import { useMotionValueEvent, useScroll, useSpring } from "motion/react";
import { useEffect, useRef, useState } from "react";

import { wantsStill } from "@/lib/calm";
import { coarseToFine, createPlayer, type Player } from "@/lib/frames";

const matches = (q: string) => typeof window !== "undefined" && window.matchMedia(q).matches;
export const PORTRAIT = "(max-aspect-ratio: 4/5)";
/** Every second picture is enough for the distance the page scrolls, and half the download. */
const everySecond = (count: number) => coarseToFine(count).filter((i) => i % 2 === 0 || i === count - 1);

/**
 * Ties a film to a tall section: its first frame when the section reaches the top of the window, its
 * last when the section ends. `stills` are the only frames used for readers who ask for less motion or
 * less data; the picture then changes in steps. `pace` turns the position in the section into the position
 * in the film. `onMove` gets the first, 0 to 1, and the frame.
 */
export function useFilm({ cut, count, stills, pace = (at) => at, onMove }: {
  cut: (portrait: boolean) => string;
  count: number;
  stills: number[];
  pace?: (at: number) => number;
  onMove: (at: number, frame: number) => void;
}) {
  const section = useRef<HTMLElement>(null);
  const canvas = useRef<HTMLCanvasElement>(null);
  const player = useRef<Player | null>(null);
  const calm = useRef(false);
  const frames = useRef<number[]>(stills);
  const [portrait, setPortrait] = useState(false);
  const { scrollYProgress } = useScroll({ target: section, offset: ["start start", "end end"] });
  const smooth = useSpring(scrollYProgress, { stiffness: 260, damping: 42, mass: 0.6, skipInitialAnimation: true });

  const apply = (at: number) => {
    const filmAt = Math.min(1, Math.max(0, pace(at)));
    player.current?.show(filmAt);
    const frame = Math.round(filmAt * (count - 1));
    // What is drawn over the picture has to match the picture, so only fetched frames are reported.
    onMove(at, frames.current.reduce((a, b) => (Math.abs(b - frame) < Math.abs(a - frame) ? b : a), 0));
  };
  useMotionValueEvent(smooth, "change", (at) => {
    if (!calm.current) apply(at);
  });
  useMotionValueEvent(scrollYProgress, "change", (at) => {
    if (calm.current) apply(at);
  });

  useEffect(() => {
    const shape = window.matchMedia(PORTRAIT);
    const read = () => setPortrait(shape.matches);
    read();
    shape.addEventListener("change", read);
    return () => shape.removeEventListener("change", read);
  }, []);

  useEffect(() => {
    const el = canvas.current!;
    calm.current = wantsStill();
    frames.current = calm.current ? stills : everySecond(count);
    const folder = cut(matches(PORTRAIT));
    let mine: Player | null = null;
    const near = new IntersectionObserver(([e]) => {
      if (!e.isIntersecting) return;
      near.disconnect();
      mine = createPlayer(el, (i) => `/film/${folder}/${String(i).padStart(3, "0")}.avif`, count, frames.current);
      player.current = mine;
      apply(scrollYProgress.get());
    }, { rootMargin: "1200px 0px" });
    near.observe(el);
    const size = new ResizeObserver(() => mine?.resize());
    size.observe(el);
    return () => {
      near.disconnect();
      size.disconnect();
      mine?.dispose();
      delete el.dataset.on;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps -- the film's description is constant; only the shape changes
  }, [portrait]);

  return { section, canvas, portrait };
}

/** 0 outside [a, d], 1 inside [b, c], and even in between. */
export function fade(at: number, [a, b, c, d]: readonly [number, number, number, number]) {
  if (at < a || at > d) return 0;
  if (at < b) return (at - a) / (b - a);
  return at > c ? (d - at) / (d - c) : 1;
}
