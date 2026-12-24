/**
 * Plays a film as the reader scrolls: numbered pictures drawn on a canvas.
 *
 * The first picture is already on the page as an <img>, so nothing here delays it. The rest arrive
 * coarse to fine (ends, middle, quarters, ...), and until a frame is in, the nearest one stands in.
 * Only the first few are fetched before the reader starts to scroll.
 */
export type Player = { show: (at: number) => void; resize: () => void; dispose: () => void };

/** 0, last, then ever smaller steps between them. */
export function coarseToFine(count: number): number[] {
  const order = [0, count - 1];
  for (let step = 2 ** Math.ceil(Math.log2(count)); step >= 1; step /= 2)
    for (let i = 0; i < count; i += step) order.push(i);
  return [...new Set(order)];
}

export function createPlayer(canvas: HTMLCanvasElement, url: (i: number) => string, count: number, frames: number[]): Player {
  const pen = canvas.getContext("2d")!;
  const got = new Map<number, HTMLImageElement>();
  const queue = [...frames];
  let ahead = 9; // how many to fetch before the first scroll
  let waiting = 0;
  let want = 0;
  let drawn = -1;
  let busy = false;
  let gone = false;

  const nearest = () => {
    let best = -1;
    for (const i of got.keys()) if (best < 0 || Math.abs(i - want) < Math.abs(best - want)) best = i;
    return best;
  };
  const paint = (i: number) => {
    const img = got.get(i)!;
    const { width: W, height: H } = canvas;
    const k = Math.max(W / img.naturalWidth, H / img.naturalHeight); // like object-fit: cover
    const [w, h] = [img.naturalWidth * k, img.naturalHeight * k];
    pen.clearRect(0, 0, W, H);
    pen.drawImage(img, (W - w) / 2, (H - h) / 2, w, h);
    drawn = i;
    canvas.dataset.on = "";
  };
  // The browser may have dropped a picture's pixels to save memory. Unpacking it again happens off the
  // main thread, one picture at a time, so scrolling never waits for it.
  const draw = async () => {
    if (busy) return;
    busy = true;
    for (let i = nearest(); !gone && i >= 0 && i !== drawn; i = nearest()) {
      await got.get(i)!.decode().catch(() => undefined);
      if (!gone) paint(i);
    }
    busy = false;
  };
  const next = () => {
    if (gone || !queue.length) return;
    if (want === 0 && ahead <= 0) return void waiting++;
    ahead--;
    const i = queue.shift()!;
    const img = new Image();
    img.src = url(i);
    img.decode().then(() => {
      got.set(i, img);
      draw();
    }).catch(() => undefined).finally(next);
  };

  const player: Player = {
    show(at) {
      want = Math.round(Math.min(1, Math.max(0, at)) * (count - 1));
      draw();
      if (want > 0) for (; waiting > 0; waiting--) next();
    },
    resize() {
      const box = canvas.getBoundingClientRect();
      const k = Math.min(window.devicePixelRatio || 1, 1920 / Math.max(box.width, 1));
      canvas.width = Math.round(box.width * k);
      canvas.height = Math.round(box.height * k);
      if (drawn >= 0) paint(drawn);
    },
    dispose() {
      gone = true;
      got.clear();
    },
  };
  player.resize();
  for (let n = 0; n < 5; n++) next();
  return player;
}
