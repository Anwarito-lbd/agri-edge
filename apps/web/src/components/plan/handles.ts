import type { LatLng } from "@/lib/planner";

/** What the flat map and the tilted one share about the outline's handles. */
export const MOVE_ICON =
  '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M12 3v18M3 12h18M9 6l3-3 3 3M9 18l3 3 3-3M6 9l-3 3 3 3M18 9l3 3-3 3"/></svg>';

/** One press of an arrow key, in metres east and north. */
export const STEPS: Record<string, [number, number]> = { ArrowUp: [0, 10], ArrowDown: [0, -10], ArrowLeft: [-10, 0], ArrowRight: [10, 0] };

export const along = (a: LatLng, b: LatLng, k: number): LatLng => [a[0] + (b[0] - a[0]) * k, a[1] + (b[1] - a[1]) * k];
