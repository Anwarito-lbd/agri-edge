"use client";

import Image from "next/image";
import { useState } from "react";

/** One photo twice: untouched on the right of the line, with the detector's boxes on the left. */
export function Compare({ before, after, width, height, alt, label, marked, plain }: {
  before: string;
  after: string;
  width: number;
  height: number;
  alt: string;
  label: string;
  marked: string;
  plain: string;
}) {
  const [at, setAt] = useState(58);
  const sizes = "(max-width: 900px) 100vw, 720px";
  return (
    <div className="compare" style={{ "--at": `${at}%`, aspectRatio: `${width} / ${height}` } as React.CSSProperties}>
      <Image src={before} width={width} height={height} alt="" sizes={sizes} />
      <Image className="compare-top" src={after} width={width} height={height} alt={alt} sizes={sizes} />
      <span className="compare-tag marked" aria-hidden="true">{marked}</span>
      <span className="compare-tag plain" aria-hidden="true">{plain}</span>
      <i className="compare-line" aria-hidden="true" />
      <input type="range" min={0} max={100} value={at} aria-label={label} onChange={(e) => setAt(Number(e.target.value))} />
    </div>
  );
}
