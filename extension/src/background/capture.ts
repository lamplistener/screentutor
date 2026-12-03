// ScreenTutor background — screenshot capture + downscale (@manifestops lane).
// captureVisibleTab needs activeTab, which is granted by invoking the
// extension (popup click / command) — so capture always happens in the SW
// right after a user gesture, never in the background (brief section 14).
// Downscale to ~1568px on the long edge (vision-model sweet spot), re-encode
// JPEG 0.8, and mask credential fields out of the image before upload.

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
 * Captures the visible tab, masks redactRects (viewport CSS px) and returns
 * the downscaled JPEG as base64 (no data: prefix).
 */
export async function captureScreenshot(
  viewportCss: { w: number; h: number },
  redactRects: RedactRect[]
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

  const blob = await (await fetch(dataUrl)).blob();
  const bitmap = await createImageBitmap(blob);
  try {
    const longEdge = Math.max(bitmap.width, bitmap.height);
    const scale = Math.min(1, MAX_LONG_EDGE / longEdge);
    const width = Math.max(1, Math.round(bitmap.width * scale));
    const height = Math.max(1, Math.round(bitmap.height * scale));

    const canvas = new OffscreenCanvas(width, height);
    const ctx = canvas.getContext('2d');
    if (!ctx) throw new Error('OffscreenCanvas 2d context unavailable in service worker.');
    ctx.drawImage(bitmap, 0, 0, width, height);

    // Credential masking: rects arrive in viewport CSS px; the screenshot is
    // device px, so the per-axis capture factor converts them. Filling on the
    // downscaled canvas avoids allocating a full-resolution copy.
    const vw = viewportCss.w > 0 ? viewportCss.w : width;
    const vh = viewportCss.h > 0 ? viewportCss.h : height;
    const fx = width / vw;
    const fy = height / vh;
    ctx.fillStyle = '#0b0b12';
    for (const r of redactRects) {
      ctx.fillRect(Math.floor(r.x * fx), Math.floor(r.y * fy), Math.ceil(r.w * fx), Math.ceil(r.h * fy));
    }

    const outBlob = await canvas.convertToBlob({ type: 'image/jpeg', quality: JPEG_QUALITY });
    const base64 = arrayBufferToBase64(await outBlob.arrayBuffer());
    return { base64, width, height };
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
