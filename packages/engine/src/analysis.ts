// Product-photo analysis: bottle silhouette, luminance and lighting.
//
// Studio product photos have a clean, near-uniform background, so the
// silhouette can be recovered by colour distance from the background
// (or straight from the alpha channel when the photo is a cut-out PNG).
// Everything downstream — the cylindrical wrap radius, the surface
// shading, the specular re-light — is driven by what's found here.

import type { BottleAnalysis } from "./types";

const MIN_RUN = 4; // consecutive foreground px required to call an edge

function boxBlur(src: Float32Array, w: number, h: number, radius: number, passes = 2): Float32Array {
  const a = src.slice();
  const b = new Float32Array(src.length);
  const r = Math.max(1, Math.round(radius));
  const norm = 1 / (2 * r + 1);
  for (let p = 0; p < passes; p++) {
    // horizontal
    for (let y = 0; y < h; y++) {
      const row = y * w;
      let acc = 0;
      for (let x = -r; x <= r; x++) acc += a[row + Math.min(w - 1, Math.max(0, x))];
      for (let x = 0; x < w; x++) {
        b[row + x] = acc * norm;
        const xa = Math.min(w - 1, x + r + 1);
        const xs = Math.max(0, x - r);
        acc += a[row + xa] - a[row + xs];
      }
    }
    // vertical
    for (let x = 0; x < w; x++) {
      let acc = 0;
      for (let y = -r; y <= r; y++) acc += b[Math.min(h - 1, Math.max(0, y)) * w + x];
      for (let y = 0; y < h; y++) {
        a[y * w + x] = acc * norm;
        const ya = Math.min(h - 1, y + r + 1);
        const ys = Math.max(0, y - r);
        acc += b[ya * w + x] - b[ys * w + x];
      }
    }
  }
  return a;
}

function smooth1d(src: Float32Array, radius: number): Float32Array {
  const out = new Float32Array(src.length);
  for (let i = 0; i < src.length; i++) {
    if (Number.isNaN(src[i])) { out[i] = NaN; continue; }
    let acc = 0, n = 0;
    for (let k = -radius; k <= radius; k++) {
      const v = src[i + k];
      if (v !== undefined && !Number.isNaN(v)) { acc += v; n++; }
    }
    out[i] = acc / n;
  }
  return out;
}

function median(values: number[]): number {
  if (values.length === 0) return 0;
  const s = [...values].sort((a, b) => a - b);
  return s[s.length >> 1];
}

export function analyzeBottle(
  img: HTMLImageElement,
  W: number,
  H: number,
): BottleAnalysis {
  const photo = document.createElement("canvas");
  photo.width = W;
  photo.height = H;
  const ctx = photo.getContext("2d", { willReadFrequently: true })!;
  ctx.imageSmoothingQuality = "high";

  const ratio = Math.min(W / img.naturalWidth, H / img.naturalHeight);
  const dw = img.naturalWidth * ratio;
  const dh = img.naturalHeight * ratio;
  const dx = (W - dw) / 2;
  const dy = (H - dh) / 2;
  ctx.drawImage(img, dx, dy, dw, dh);

  const empty: BottleAnalysis = {
    ok: false, width: W, height: H, photo, dx, dy, dw, dh,
    left: new Float32Array(H).fill(NaN), right: new Float32Array(H).fill(NaN),
    top: 0, bottom: H - 1, rRef: dw * 0.28,
    lum: new Float32Array(W * H), shade: new Float32Array(W * H).fill(1),
    glass: [128, 128, 128], thetaL: -0.35, ambient: 0.5,
  };

  let data: Uint8ClampedArray;
  try {
    data = ctx.getImageData(0, 0, W, H).data;
  } catch {
    // tainted canvas (no CORS) — fall back to a fixed silhouette guess
    return synthFallback(empty);
  }

  const x0 = Math.ceil(dx), x1 = Math.floor(dx + dw);
  const y0 = Math.ceil(dy), y1 = Math.floor(dy + dh);

  // ── Background estimate from the photo border ────────────────────────────
  let hasAlphaCutout = false;
  const br: number[] = [], bg: number[] = [], bb: number[] = [];
  const step = Math.max(2, Math.floor(dw / 80));
  const sampleAt = (x: number, y: number) => {
    const i = (y * W + x) * 4;
    if (data[i + 3] < 250) hasAlphaCutout = true;
    br.push(data[i]); bg.push(data[i + 1]); bb.push(data[i + 2]);
  };
  for (let x = x0; x < x1; x += step) { sampleAt(x, y0 + 1); sampleAt(x, y1 - 2); }
  for (let y = y0; y < y1; y += step) { sampleAt(x0 + 1, y); sampleAt(x1 - 2, y); }
  const bgCol = [median(br), median(bg), median(bb)];

  const isFg = (i: number): boolean => {
    if (hasAlphaCutout) return data[i + 3] > 24;
    const dr = data[i] - bgCol[0];
    const dg = data[i + 1] - bgCol[1];
    const db = data[i + 2] - bgCol[2];
    return dr * dr + dg * dg + db * db > 32 * 32;
  };

  // ── Per-row silhouette scan ───────────────────────────────────────────────
  const left = new Float32Array(H).fill(NaN);
  const right = new Float32Array(H).fill(NaN);
  for (let y = y0; y < y1; y++) {
    let run = 0;
    for (let x = x0; x < x1; x++) {
      if (isFg((y * W + x) * 4)) { if (++run >= MIN_RUN) { left[y] = x - MIN_RUN + 1; break; } }
      else run = 0;
    }
    if (Number.isNaN(left[y])) continue;
    run = 0;
    for (let x = x1 - 1; x >= x0; x--) {
      if (isFg((y * W + x) * 4)) { if (++run >= MIN_RUN) { right[y] = x + MIN_RUN - 1; break; } }
      else run = 0;
    }
    if (right[y] - left[y] < 8) { left[y] = NaN; right[y] = NaN; }
  }

  // Keep only the longest contiguous run of valid rows (drops stray props).
  let bestStart = -1, bestLen = 0, curStart = -1, curLen = 0;
  for (let y = y0; y <= y1; y++) {
    const valid = y < y1 && !Number.isNaN(left[y]);
    if (valid) { if (curStart < 0) curStart = y; curLen++; }
    else { if (curLen > bestLen) { bestLen = curLen; bestStart = curStart; } curStart = -1; curLen = 0; }
  }
  if (bestLen < dh * 0.25) return synthFallback(empty);
  const top = bestStart;
  let bottom = bestStart + bestLen - 1;
  // Product shots stand the bottle on a soft floor shadow that reads as
  // foreground and flares wider than the body — trim those rows off.
  {
    const widths: number[] = [];
    for (let y = Math.round(top + bestLen * 0.3); y < top + bestLen * 0.7; y++) {
      widths.push(right[y] - left[y]);
    }
    const medW = median(widths);
    let trimmed = 0;
    const maxTrim = Math.round(bestLen * 0.18);
    // a bottle ends at full body width; the shadow band under it is first
    // narrower (ellipse tail) then wider (flare) — trim both deviations
    while (bottom > top && trimmed < maxTrim) {
      const w = right[bottom] - left[bottom];
      if (Math.abs(w - medW) <= medW * 0.06) break;
      left[bottom] = NaN; right[bottom] = NaN; bottom--; trimmed++;
    }
  }
  for (let y = 0; y < H; y++) if (y < top || y > bottom) { left[y] = NaN; right[y] = NaN; }
  // fill small interior gaps by interpolation, then smooth
  for (let y = top; y <= bottom; y++) {
    if (!Number.isNaN(left[y])) continue;
    const a = y - 1;
    let b = y + 1;
    while (b <= bottom && Number.isNaN(left[b])) b++;
    if (b > bottom) b = a;
    const t = b === a ? 0 : (y - a) / (b - a);
    left[y] = left[a] + (left[b] - left[a]) * t;
    right[y] = right[a] + (right[b] - right[a]) * t;
  }
  const sLeft = smooth1d(left, 5);
  const sRight = smooth1d(right, 5);

  let rRef = 0;
  for (let y = top; y <= bottom; y++) rRef = Math.max(rRef, (sRight[y] - sLeft[y]) / 2);

  // ── Luminance + shading maps ──────────────────────────────────────────────
  const lum = new Float32Array(W * H);
  for (let i = 0, p = 0; p < lum.length; i += 4, p++) {
    lum[p] = (0.299 * data[i] + 0.587 * data[i + 1] + 0.114 * data[i + 2]) / 255;
  }
  const blurred = boxBlur(lum, W, H, Math.max(3, rRef * 0.06));

  // mean luminance inside the silhouette
  let acc = 0, n = 0;
  const inside: number[] = [];
  for (let y = top; y <= bottom; y += 2) {
    const l = Math.ceil(sLeft[y]), r = Math.floor(sRight[y]);
    for (let x = l; x <= r; x += 2) { acc += lum[y * W + x]; n++; inside.push(lum[y * W + x]); }
  }
  const meanLum = n ? acc / n : 0.5;
  inside.sort((a, b) => a - b);
  const ambient = inside.length ? inside[Math.floor(inside.length * 0.25)] : 0.4;

  const shade = new Float32Array(W * H).fill(1);
  const inv = 1 / Math.max(0.08, meanLum);
  for (let p = 0; p < shade.length; p++) {
    shade[p] = Math.min(1.9, Math.max(0.28, blurred[p] * inv));
  }

  // ── Key light angle: where is the brightest column on the body? ─────────
  const thetas: number[] = [];
  for (let y = Math.round(top + bestLen * 0.3); y < top + bestLen * 0.72; y += 3) {
    const l = sLeft[y], r = sRight[y];
    const cx = (l + r) / 2, rad = (r - l) / 2;
    if (rad < rRef * 0.4) continue;
    let bx = -1, bv = -1;
    for (let x = Math.ceil(l + 2); x < r - 2; x++) {
      const v = blurred[y * W + x];
      if (v > bv) { bv = v; bx = x; }
    }
    if (bx < 0) continue;
    const u = Math.max(-0.9, Math.min(0.9, (bx - cx) / rad));
    thetas.push(Math.asin(u));
  }
  const thetaL = thetas.length ? median(thetas) : -0.35;

  // ── Glass base colour (median inside the body's central band) ───────────
  const gr: number[] = [], gg: number[] = [], gb: number[] = [];
  for (let y = Math.round(top + bestLen * 0.35); y < top + bestLen * 0.7; y += 4) {
    const l = sLeft[y], r = sRight[y];
    const cx = (l + r) / 2, rad = (r - l) / 2;
    for (let x = Math.round(cx - rad * 0.45); x <= cx + rad * 0.45; x += 4) {
      const i = (y * W + x) * 4;
      gr.push(data[i]); gg.push(data[i + 1]); gb.push(data[i + 2]);
    }
  }
  const glass: [number, number, number] = [median(gr) || 128, median(gg) || 128, median(gb) || 128];

  return {
    ok: true, width: W, height: H, photo, dx, dy, dw, dh,
    left: sLeft, right: sRight, top, bottom, rRef,
    lum, shade, glass, thetaL, ambient,
  };
}

/** When detection can't run (busy background / tainted canvas), assume a
 *  centred bottle occupying ~56% of the photo width. */
function synthFallback(base: BottleAnalysis): BottleAnalysis {
  const { height: H, dx, dy, dw, dh } = base;
  const top = Math.round(dy + dh * 0.06);
  const bottom = Math.round(dy + dh * 0.97);
  const cx = dx + dw / 2;
  const r = dw * 0.28;
  const left = new Float32Array(H).fill(NaN);
  const right = new Float32Array(H).fill(NaN);
  for (let y = top; y <= bottom; y++) { left[y] = cx - r; right[y] = cx + r; }
  return { ...base, ok: false, left, right, top, bottom, rRef: r };
}
