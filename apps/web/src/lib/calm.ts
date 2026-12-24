/** True when the reader asked for less motion or less data: show a still picture instead. Browser only. */
export function wantsStill(): boolean {
  const saveData = (navigator as { connection?: { saveData?: boolean } }).connection?.saveData;
  return Boolean(saveData) || window.matchMedia("(prefers-reduced-motion: reduce)").matches;
}
