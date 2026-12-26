"use client";

import { useEffect, useRef } from "react";

const SIZE_CM = 20;

/** A leafy weed around the origin, 300 units across. */
export function drawWeed(g: CanvasRenderingContext2D) {
  for (let i = 0; i < 9; i++) {
    g.save();
    g.rotate((i * 2 * Math.PI) / 9 + (i % 2) * 0.15);
    g.scale(i % 2 ? 0.75 : 1, 1);
    g.fillStyle = i % 2 ? "#5f9144" : "#3f7a3e";
    g.beginPath();
    g.moveTo(0, 0);
    g.bezierCurveTo(46, -40, 40, -110, 0, -150);
    g.bezierCurveTo(-40, -110, -46, -40, 0, 0);
    g.fill();
    g.strokeStyle = "#b9d39a";
    g.lineWidth = 4;
    g.beginPath();
    g.moveTo(0, -10);
    g.lineTo(0, -130);
    g.stroke();
    g.restore();
  }
}

/** Shrink a square picture to n pixels across. Halved step by step, so every camera pixel is an average. */
export function shrink(big: HTMLCanvasElement, out: HTMLCanvasElement, n: number) {
  out.width = out.height = n;
  const o = out.getContext("2d")!;
  o.imageSmoothingQuality = "high";
  let from = big;
  while (from.width > n * 2) {
    const half = document.createElement("canvas");
    half.width = half.height = from.width >> 1;
    half.getContext("2d")!.drawImage(from, 0, 0, half.width, half.width);
    from = half;
  }
  o.drawImage(from, 0, 0, n, n);
}

/** A 20 cm weed, drawn with as many pixels as the camera would give it from this height. */
export function WeedPixels({ pixelCm, label }: { pixelCm: number; label: string }) {
  const ref = useRef<HTMLCanvasElement>(null);
  const n = Math.max(1, Math.round(SIZE_CM / pixelCm));
  useEffect(() => {
    const big = document.createElement("canvas");
    big.width = big.height = 320;
    const g = big.getContext("2d")!;
    g.fillStyle = "#8a7355";
    g.fillRect(0, 0, 320, 320);
    g.translate(160, 160);
    drawWeed(g);
    shrink(big, ref.current!, n);
  }, [n]);
  return <canvas ref={ref} role="img" aria-label={label} />;
}
