import type { ReactNode } from "react";

/**
 * The top of a page: words over one of the rendered field pictures (mechanical/blender_field.py).
 * `under` leaves open sky for the words; the busier two carry them on a panel. Without a picture, the
 * passes of a flight are drawn once beside the words.
 */
export function PageTop({ title, lede, picture, alt, children }: {
  title: string;
  lede?: string;
  picture?: "above" | "under" | "dusk";
  alt?: string;
  children?: ReactNode;
}) {
  return (
    <section className={`page-top ${picture ?? "plain"}`}>
      {picture && (
        <picture>
          <img
            src={`/models/field-${picture}-2400.webp`}
            srcSet={`/models/field-${picture}-1200.webp 1200w, /models/field-${picture}-2400.webp 2400w`}
            sizes="100vw"
            alt={alt ?? ""}
            fetchPriority="high"
          />
        </picture>
      )}
      {!picture && (
        <svg className="page-top-passes" viewBox="0 0 600 260" preserveAspectRatio="xMinYMid slice" aria-hidden="true" focusable="false">
          {[0, 1, 2, 3, 4].map((i) => (
            <path key={i} style={{ "--i": i } as React.CSSProperties} className={i % 2 ? "back" : "out"} d={`M${80 - i * 13} ${26 + i * 52}H620`} />
          ))}
        </svg>
      )}
      <div className="wrap">
        <div className="page-top-copy">
          <h1>{title}</h1>
          {lede && <p className="lede">{lede}</p>}
          {children}
        </div>
      </div>
    </section>
  );
}
