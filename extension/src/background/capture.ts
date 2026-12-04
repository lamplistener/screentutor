// ScreenTutor background — screenshot capture + downscale + grid burn
// (@manifestops lane). captureVisibleTab needs activeTab, which is granted by
// invoking the extension (popup click / command) — so capture always happens
// in the SW right after a user gesture, never in the background (brief
// section 14). Downscale to ~1568px on the long edge (vision-model sweet
// spot), re-encode JPEG 0.8, mask credential fields, and burn the labeled
// A-J / 1-10 grid onto chart/image rects (brief section 8.4).

/** Max long edge sent to the model (brief section 7). */
export const MAX_LONG_EDGE = 1568;
/** Re-encode quality after downscale (brief section 7). */
export const JPEG_QUALITY = 0.8;

export interface CapturedImage {
  base64: string;
  width: number;
  height: number;
}

interface RedactRect {
  x: number;
  y: number;
  w: number;
  h: number;
}

/**
 * A chart/image PageMap item the grid is burned for (brief section 8.4): the
 * model answers with {"grid":"D4","of":"<id>"} and the client resolves the
 * cell to a fraction of THIS rect. Rect is viewport CSS px [x, y, w, h].
 */
export interface GridTarget {
  id: string;
  rect: readonly [number, number, number, number];
}

interface RedactRect {
  x: number;
  y: number;
  w: number;
  h: number;
}

const GRID_COLS = 10; // A-J
const GRID_ROWS = 10; // 1-10
/** Minimum viewport-CSS-px size for a grid to be useful at all. */
const MIN_GRID_SIZE_CSS = 48;
/** Skip per-cell labels below this downscaled-px cell size (lines remain). */
const MIN_LABEL_CELL_PX = 13;

/** Column letter for a 0-based column index: 0 -> 'A', 9 -> 'J'. */
export function gridColLabel(col: number): string {
  return String.fromCharCode(65 + Math.min(GRID_COLS - 1, Math.max(0, Math.floor(col))));
}

/** Cell label for 0-based col/row: (3, 3) -> 'D4' — matches the Target grid
 *  regex ^[A-J]([1-9]|10)$ in shared/schema.ts. */
export function gridCellLabel(col: number, row: number): string {
  return gridColLabel(col) + String(Math.min(GRID_ROWS, Math.max(0, Math.floor(row)) + 1));
}

/** The n+1 boundary positions dividing [origin, origin+length] into n cells. */
export function gridDivisions(origin: number, length: number, n: number): number[] {
  const out: number[] = [];
  for (let i = 0; i <= n; i++) out.push(origin + (length * i) / n);
  return out;
}

/**
 * Burns a faint labeled A-J / 1-10 grid INSIDE each target rect onto the
 * downscaled screenshot (brief section 8.4). Lines are drawn twice — white
 * then black — so they stay visible on light and dark plots alike; cell
 * labels are dark-outlined white (halo) for the same reason (section 13).
 * Rects arrive in viewport CSS px and are mapped by the per-axis capture
 * factors fx/fy; the burn is clipped to the rect so it never bleeds outside.
 */
export function burnGrids(
  ctx: OffscreenCanvasRenderingContext2D,
  targets: GridTarget[],
  fx: number,
  fy: number
): void {
  for (const target of targets) {
    const [cx, cy, cw, ch] = target.rect;
    if (!Number.isFinite(cx) || !Number.isFinite(cy) || !(cw >= MIN_GRID_SIZE_CSS && ch >= MIN_GRID_SIZE_CSS)) {
      continue; // degenerate/too-small rect: no grid (never throw into capture)
    }
    const x = cx * fx;
    const y = cy * fy;
    const w = cw * fx;
    const h = ch * fy;

    ctx.save();
    ctx.beginPath();
    ctx.rect(x, y, w, h);
    ctx.clip();
    ctx.lineWidth = 1;

    const xs = gridDivisions(x, w, GRID_COLS);
    const ys = gridDivisions(y, h, GRID_ROWS);
    for (const stroke of ['rgba(255,255,255,0.30)', 'rgba(0,0,0,0.30)']) {
      ctx.strokeStyle = stroke;
      ctx.beginPath();
      for (let i = 1; i < GRID_COLS; i++) {
        const gx = Math.round(xs[i]) + 0.5;
        ctx.moveTo(gx, y);
        ctx.lineTo(gx, y + h);
      }
      for (let i = 1; i < GRID_ROWS; i++) {
        const gy = Math.round(ys[i]) + 0.5;
        ctx.moveTo(x, gy);
        ctx.lineTo(x + w, gy);
      }
      ctx.stroke();
    }

    const cellW = w / GRID_COLS;
    const cellH = h / GRID_ROWS;
    if (cellW >= MIN_LABEL_CELL_PX && cellH >= MIN_LABEL_CELL_PX) {
      // Labels are what the model actually reads ("D4") — keep them small but
      // clearly legible on any background: white fill + dark halo (13), and a
      // higher alpha than the lines (the plot must stay readable, the labels
      // must not wash out — vision models misread faint text).
      const fontPx = Math.max(8, Math.min(11, Math.floor(cellH * 0.4)));
      ctx.font = `${fontPx}px sans-serif`;
      ctx.textBaseline = 'top';
      ctx.globalAlpha = 0.85;
      ctx.lineWidth = 2;
      const padX = Math.max(1, cellW * 0.06);
      const padY = Math.max(1, cellH * 0.06);
      for (let c = 0; c < GRID_COLS; c++) {
        for (let r = 0; r < GRID_ROWS; r++) {
          const label = gridCellLabel(c, r);
          const lx = xs[c] + padX;
          const ly = ys[r] + padY;
          ctx.strokeStyle = 'rgba(0,0,0,0.85)';
          ctx.strokeText(label, lx, ly);
          ctx.fillStyle = 'rgba(255,255,255,0.92)';
          ctx.fillText(label, lx, ly);
        }
      }
      ctx.globalAlpha = 1;
    }
    ctx.restore();
  }
}

/** Shared pipeline: downscale -> redact -> grid burn -> JPEG 0.8 -> base64. */
async function processBitmap(
  bitmap: ImageBitmap,
  viewportCss: { w: number; h: number },
  redactRects: RedactRect[],
  gridTargets: GridTarget[]
): Promise<CapturedImage> {
  const longEdge = Math.max(bitmap.width, bitmap.height);
  const scale = Math.min(1, MAX_LONG_EDGE / longEdge);
  const width = Math.max(1, Math.round(bitmap.width * scale));
  const height = Math.max(1, Math.round(bitmap.height * scale));

  const canvas = new OffscreenCanvas(width, height);
  const ctx = canvas.getContext('2d');
  if (!ctx) throw new Error('OffscreenCanvas 2d context unavailable in service worker.');
  ctx.drawImage(bitmap, 0, 0, width, height);

  // Per-axis capture factors convert viewport-CSS-px rects (redact + grid)
  // into downscaled-image px. Filling/burning on the downscaled canvas
  // avoids allocating a full-resolution copy.
  const vw = viewportCss.w > 0 ? viewportCss.w : width;
  const vh = viewportCss.h > 0 ? viewportCss.h : height;
  const fx = width / vw;
  const fy = height / vh;

  ctx.fillStyle = '#0b0b12';
  for (const r of redactRects) {
    ctx.fillRect(Math.floor(r.x * fx), Math.floor(r.y * fy), Math.ceil(r.w * fx), Math.ceil(r.h * fy));
  }

  burnGrids(ctx, gridTargets, fx, fy);

  const outBlob = await canvas.convertToBlob({ type: 'image/jpeg', quality: JPEG_QUALITY });
  const base64 = arrayBufferToBase64(await outBlob.arrayBuffer());
  return { base64, width, height };
}

/** Crop the raw bitmap to a viewport-CSS-px rect (the region-snip flow): the
 * caller remaps redact/grid/pageMap rects BEFORE calling, so the pipeline
 * (downscale -> redact -> burn) runs on the crop exactly as it would on the
 * full page. Returns the cropped bitmap (caller closes it). */
async function cropBitmap(
  bitmap: ImageBitmap,
  focusRect: [number, number, number, number],
  viewportCss: { w: number; h: number }
): Promise<ImageBitmap> {
  const sx = viewportCss.w > 0 ? bitmap.width / viewportCss.w : 1;
  const sy = viewportCss.h > 0 ? bitmap.height / viewportCss.h : 1;
  const [rx, ry, rw, rh] = focusRect;
  const x = Math.max(0, Math.min(bitmap.width - 1, Math.round(rx * sx)));
  const y = Math.max(0, Math.min(bitmap.height - 1, Math.round(ry * sy)));
  const w = Math.max(1, Math.min(bitmap.width - x, Math.round(rw * sx)));
  const h = Math.max(1, Math.min(bitmap.height - y, Math.round(rh * sy)));
  const canvas = new OffscreenCanvas(w, h);
  const ctx = canvas.getContext('2d');
  if (!ctx) throw new Error('OffscreenCanvas 2d context unavailable in service worker.');
  ctx.drawImage(bitmap, x, y, w, h, 0, 0, w, h);
  return canvas.transferToImageBitmap();
}

/**
 * Captures the visible tab, masks redactRects, burns chart/image grids and
 * returns the downscaled JPEG as base64 (no data: prefix). focusRect crops
 * the raw capture to the region BEFORE the pipeline (region-snip asks).
 */
export async function captureScreenshot(
  viewportCss: { w: number; h: number },
  redactRects: RedactRect[],
  gridTargets: GridTarget[] = [],
  focusRect?: [number, number, number, number]
): Promise<CapturedImage> {
  let dataUrl: string;
  try {
    dataUrl = await chrome.tabs.captureVisibleTab(undefined, { format: 'jpeg', quality: 100 });
  } catch (err) {
    const raw = String((err as Error).message || err);
    if (/not been invoked|activeTab/i.test(raw)) {
      throw new Error(
        'Capture was not granted on this tab — click the ScreenTutor toolbar icon (or press Alt+Shift+A) here once, then ask again.'
      );
    }
    throw new Error('Screenshot failed: ' + raw.slice(0, 200));
  }

  let bitmap = await createImageBitmap(await (await fetch(dataUrl)).blob());
  try {
    let effectiveViewport = viewportCss;
    if (focusRect) {
      const cropped = await cropBitmap(bitmap, focusRect, viewportCss);
      bitmap.close();
      bitmap = cropped;
      // the remapped redact/grid rects are crop-local: the pipeline's CSS
      // viewport is now the crop's size, not the full page's
      effectiveViewport = { w: focusRect[2], h: focusRect[3] };
    }
    return await processBitmap(bitmap, effectiveViewport, redactRects, gridTargets);
  } finally {
    bitmap.close();
  }
}

/**
 * Same pipeline for a caller-supplied screenshot (the SW's dev/QA bypass):
 * accepts raw base64 or a data: URL, and runs the IDENTICAL downscale +
 * redact + grid burn so automated runs gate exactly what production sends.
 */
export async function captureFromBase64(
  base64OrDataUrl: string,
  viewportCss: { w: number; h: number },
  redactRects: RedactRect[],
  gridTargets: GridTarget[] = [],
  focusRect?: [number, number, number, number]
): Promise<CapturedImage> {
  const raw = base64OrDataUrl.trimStart().startsWith('data:')
    ? base64OrDataUrl.slice(base64OrDataUrl.indexOf(',') + 1)
    : base64OrDataUrl;
  let bitmap = await createImageBitmap(await (await fetch('data:image/jpeg;base64,' + raw)).blob());
  try {
    let effectiveViewport = viewportCss;
    if (focusRect) {
      const cropped = await cropBitmap(bitmap, focusRect, viewportCss);
      bitmap.close();
      bitmap = cropped;
      effectiveViewport = { w: focusRect[2], h: focusRect[3] };
    }
    return await processBitmap(bitmap, effectiveViewport, redactRects, gridTargets);
  } finally {
    bitmap.close();
  }
}

/** arrayBuffer -> base64; chunked so String.fromCharCode stays well under
 *  argument limits. btoa exists in the service worker global scope. */
function arrayBufferToBase64(buffer: ArrayBuffer): string {
  const bytes = new Uint8Array(buffer);
  let binary = '';
  const CHUNK = 0x2000;
  for (let i = 0; i < bytes.length; i += CHUNK) {
    binary += String.fromCharCode(...bytes.subarray(i, i + CHUNK));
  }
  return btoa(binary);
}
