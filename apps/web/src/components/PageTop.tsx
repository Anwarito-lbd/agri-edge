import type { ReactNode } from "react";

/**
 * The top of a page: words over one of the rendered field pictures (mechanical/blender_field.py).
 * `under` leaves open sky for the words; the busier two carry them on a panel.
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
