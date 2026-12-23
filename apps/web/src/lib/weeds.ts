import type { Suspect } from "./three/plants";

/**
 * What the weed detector scores on each species (AP50 on its 70 held-out test photos).
 * Copied from models/imageweeds_yolox_s_CARD.md; a test fails if the two differ.
 * Canola is the crop, not one of the detector's classes.
 */
export const WEEDS: readonly { id: Suspect; ap50: number | null; verdict: "busted" | "radar" | "large" | "innocent" }[] = [
  { id: "kochia", ap50: 0.624, verdict: "radar" },
  { id: "horseweed", ap50: 0.793, verdict: "busted" },
  { id: "ragweed", ap50: 0.642, verdict: "radar" },
  { id: "pigweed", ap50: 0.153, verdict: "large" },
  { id: "waterhemp", ap50: 0.073, verdict: "large" },
  { id: "canola", ap50: null, verdict: "innocent" },
];
