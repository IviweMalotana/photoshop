// The visualiser's render engine — written from scratch, no libraries.
//
// Pipeline per frame:
//   1. build the "surface": the design (logo + text layers) drawn flat on an
//      unrolled sheet of the bottle wall (x = arc length, y = bottle rows)
//   2. inverse-map every bottle pixel back onto that sheet through a true
//      cylindrical projection (per-row radius from the detected silhouette,
//      vertical sag from the viewing angle, bilinear sampling)
//   3. shade the sampled ink per technique — silkscreen / hot-stamp foil /
//      sticker — using the photo's own light: its blurred luminance drives
//      the shading and its real specular glints are re-composited on top.

import type {
  BottleAnalysis,
  Finish,
  FinishOptions,
  FoilType,
  Layer,
  Substrate,
  TextLayer,
} from "./types";

// How much the wrap "sags" vertically toward the silhouette edges — the
// projection of the cylinder cross-section seen slightly from above.
const SAG_K = 0.085;
// Keep the print marginally inside the detected silhouette.
const EDGE_INSET = 0.99;

export const FOIL_COLORS: Record<Exclude<FoilType, "holographic">, [number, number, number]> = {
  gold: [211, 172, 61],
  silver: [198, 200, 204],
  copper: [188, 121, 60],
  rose_gold: [201, 128, 138],
};

const HOLO_STOPS: [number, number, number][] = [
  [255, 64, 148], [148, 64, 255], [64, 200, 255], [64, 255, 160], [255, 224, 64], [255, 64, 148],
];

export const INK_COLORS: Record<string, string> = {
  white: "#F4F1EC",
  black: "#211E1A",
  gold: "#C9A227",
};

const SUBSTRATE_FILL: Record<Substrate, string | null> = {
  gloss_white: "#F8F7F4",
  matte_white: "#F0EDE7",
  kraft: "#C2A173",
  clear: null,
};

// ─────────────────────────────────────────────────────────────────────────────
// Surface geometry
// ─────────────────────────────────────────────────────────────────────────────

export interface SurfaceGeom {
  rRef: number;
  surfW: number;
  surfH: number;
  surfCx: number;
  top: number;
}

export function surfaceGeom(a: BottleAnalysis): SurfaceGeom {
  const surfW = Math.ceil(a.rRef * 3.4);
  const surfH = a.bottom - a.top + 1;
  return { rRef: a.rRef, surfW, surfH, surfCx: surfW / 2, top: a.top };
}

// text measuring (cached) ----------------------------------------------------

let measureCtx: CanvasRenderingContext2D | null = null;
const textMetricsCache = new Map<string, { aspect: number; unitWidth: number }>();

function measureText(layer: TextLayer): { aspect: number; unitWidth: number } {
  const key = `${layer.text}|${layer.fontFamily}|${layer.fontWeight}|${layer.tracking}`;
  const hit = textMetricsCache.get(key);
  if (hit) return hit;
  if (!measureCtx) {
    measureCtx = document.createElement("canvas").getContext("2d")!;
  }
  const ctx = measureCtx;
  ctx.font = `${layer.fontWeight} 100px ${layer.fontFamily}`;
  try { (ctx as CanvasRenderingContext2D & { letterSpacing: string }).letterSpacing = `${layer.tracking * 100}px`; } catch { /* older engines */ }
  const m = ctx.measureText(layer.text || " ");
  const w = Math.max(1, m.width);
  const asc = m.actualBoundingBoxAscent || 74;
  const desc = m.actualBoundingBoxDescent || 22;
  const out = { aspect: (asc + desc) / w, unitWidth: w / 100 };
  textMetricsCache.set(key, out);
  return out;
}

export function layerAspect(layer: Layer): number {
  return layer.kind === "image" ? layer.aspect : measureText(layer).aspect;
}

/** Rotated corner points of a layer on the surface, in surface px. */
export function layerCorners(layer: Layer, g: SurfaceGeom): [number, number][] {
  const w = layer.w * g.rRef;
  const h = w * layerAspect(layer);
  const cx = g.surfCx + layer.u * g.rRef;
  const cy = layer.yFrac * g.surfH;
  const cos = Math.cos(layer.rotation), sin = Math.sin(layer.rotation);
  const pts: [number, number][] = [
    [-w / 2, -h / 2], [w / 2, -h / 2], [w / 2, h / 2], [-w / 2, h / 2],
  ];
  return pts.map(([x, y]) => [cx + x * cos - y * sin, cy + x * sin + y * cos]);
}

export function pointInLayer(layer: Layer, g: SurfaceGeom, sx: number, sy: number): boolean {
  const w = layer.w * g.rRef;
  const h = w * layerAspect(layer);
  const cx = g.surfCx + layer.u * g.rRef;
  const cy = layer.yFrac * g.surfH;
  const cos = Math.cos(-layer.rotation), sin = Math.sin(-layer.rotation);
  const lx = (sx - cx) * cos - (sy - cy) * sin;
  const ly = (sx - cx) * sin + (sy - cy) * cos;
  const pad = Math.max(8, w * 0.04);
  return Math.abs(lx) <= w / 2 + pad && Math.abs(ly) <= h / 2 + pad;
}

/** Canvas pixel → point on the unrolled surface (or null when off-bottle). */
export function pointerToSurface(
  a: BottleAnalysis,
  x: number,
  y: number,
): { sx: number; sy: number } | null {
  const g = surfaceGeom(a);
  const yc = Math.round(Math.min(a.bottom, Math.max(a.top, y)));
  const l = a.left[yc], r = a.right[yc];
  if (Number.isNaN(l)) return null;
  const cx = (l + r) / 2;
  const rad = Math.max(4, ((r - l) / 2) * EDGE_INSET);
  const u = Math.max(-0.999, Math.min(0.999, (x - cx) / rad));
  const theta = Math.asin(u);
  const sy = (y - a.top) + SAG_K * rad * (1 - Math.cos(theta));
  return { sx: g.surfCx + theta * rad, sy };
}

/** Point on the unrolled surface → canvas pixel (for selection outlines). */
export function surfaceToCanvas(
  a: BottleAnalysis,
  sx: number,
  sy: number,
): { x: number; y: number } {
  const g = surfaceGeom(a);
  const s = sx - g.surfCx;
  let y = a.top + sy;
  let theta = 0;
  for (let i = 0; i < 3; i++) {
    const yc = Math.round(Math.min(a.bottom, Math.max(a.top, y)));
    const l = a.left[yc], r = a.right[yc];
    if (Number.isNaN(l)) break;
    const rad = Math.max(4, ((r - l) / 2) * EDGE_INSET);
    theta = Math.max(-1.52, Math.min(1.52, s / rad));
    y = a.top + sy - SAG_K * rad * (1 - Math.cos(theta));
  }
  const yc = Math.round(Math.min(a.bottom, Math.max(a.top, y)));
  const l = a.left[yc], r = a.right[yc];
  const cx = Number.isNaN(l) ? a.width / 2 : (l + r) / 2;
  const rad = Number.isNaN(l) ? g.rRef : Math.max(4, ((r - l) / 2) * EDGE_INSET);
  return { x: cx + rad * Math.sin(theta), y };
}

// ─────────────────────────────────────────────────────────────────────────────
// Surface build (flat design sheet)
// ─────────────────────────────────────────────────────────────────────────────

interface BuiltSurface {
  data: Uint8ClampedArray;
  shadow: Float32Array | null; // sticker contact-shadow alpha (0..1)
  w: number;
  h: number;
  // content bounds in surface px (including substrate + shadow margin)
  sx0: number; sy0: number; sx1: number; sy1: number;
}

function drawLayer(ctx: CanvasRenderingContext2D, layer: Layer, g: SurfaceGeom) {
  const w = layer.w * g.rRef;
  const cx = g.surfCx + layer.u * g.rRef;
  const cy = layer.yFrac * g.surfH;
  ctx.save();
  ctx.translate(cx, cy);
  ctx.rotate(layer.rotation);
  if (layer.kind === "image") {
    const h = w * layer.aspect;
    ctx.imageSmoothingQuality = "high";
    ctx.drawImage(layer.source, -w / 2, -h / 2, w, h);
  } else {
    const m = measureText(layer);
    const fontPx = w / m.unitWidth;
    ctx.font = `${layer.fontWeight} ${fontPx}px ${layer.fontFamily}`;
    try { (ctx as CanvasRenderingContext2D & { letterSpacing: string }).letterSpacing = `${layer.tracking * fontPx}px`; } catch { /* ignore */ }
    ctx.fillStyle = layer.color;
    ctx.textAlign = "center";
    ctx.textBaseline = "middle";
    ctx.fillText(layer.text, 0, 0);
  }
  ctx.restore();
}

function buildSurface(
  a: BottleAnalysis,
  layers: Layer[],
  opts: FinishOptions,
): BuiltSurface | null {
  if (layers.length === 0) return null;
  const g = surfaceGeom(a);
  const canvas = document.createElement("canvas");
  canvas.width = g.surfW;
  canvas.height = g.surfH;
  const ctx = canvas.getContext("2d", { willReadFrequently: true })!;

  // union bbox of all layers
  let x0 = Infinity, y0 = Infinity, x1 = -Infinity, y1 = -Infinity;
  for (const layer of layers) {
    for (const [px, py] of layerCorners(layer, g)) {
      x0 = Math.min(x0, px); y0 = Math.min(y0, py);
      x1 = Math.max(x1, px); y1 = Math.max(y1, py);
    }
  }

  // sticker substrate behind the layers
  if (opts.finish === "sticker") {
    const pad = Math.max(10, (x1 - x0) * 0.07);
    const rx0 = x0 - pad, ry0 = y0 - pad, rw = x1 - x0 + pad * 2, rh = y1 - y0 + pad * 2;
    const rr = Math.min(22, Math.min(rw, rh) * 0.14);
    ctx.beginPath();
    ctx.roundRect(rx0, ry0, rw, rh, rr);
    const fill = SUBSTRATE_FILL[opts.substrate];
    if (fill) {
      ctx.fillStyle = fill;
      ctx.fill();
    } else {
      // clear film: faint sheen + edge so the die-cut reads
      ctx.fillStyle = "rgba(255,255,255,0.07)";
      ctx.fill();
      ctx.strokeStyle = "rgba(255,255,255,0.30)";
      ctx.lineWidth = 1.5;
      ctx.stroke();
    }
    x0 = rx0; y0 = ry0; x1 = rx0 + rw; y1 = ry0 + rh;
  }

  for (const layer of layers) drawLayer(ctx, layer, g);

  // silkscreen single-ink flattening
  if (opts.finish === "silkscreen" && opts.ink !== "original") {
    ctx.globalCompositeOperation = "source-in";
    ctx.fillStyle = INK_COLORS[opts.ink];
    ctx.fillRect(0, 0, g.surfW, g.surfH);
    ctx.globalCompositeOperation = "source-over";
  }

  const margin = 6;
  const sx0 = Math.max(0, Math.floor(x0) - margin);
  const sy0 = Math.max(0, Math.floor(y0) - margin);
  const sx1 = Math.min(g.surfW - 1, Math.ceil(x1) + margin);
  const sy1 = Math.min(g.surfH - 1, Math.ceil(y1) + margin);
  const data = ctx.getImageData(0, 0, g.surfW, g.surfH).data;

  // sticker contact shadow: blurred copy of the surface alpha
  let shadow: Float32Array | null = null;
  if (opts.finish === "sticker") {
    const sc = document.createElement("canvas");
    sc.width = g.surfW; sc.height = g.surfH;
    const sctx = sc.getContext("2d", { willReadFrequently: true })!;
    sctx.filter = "blur(5px)";
    sctx.drawImage(canvas, 0, 0);
    const sdata = sctx.getImageData(0, 0, g.surfW, g.surfH).data;
    shadow = new Float32Array(g.surfW * g.surfH);
    for (let p = 0; p < shadow.length; p++) shadow[p] = sdata[p * 4 + 3] / 255;
  }

  return { data, shadow, w: g.surfW, h: g.surfH, sx0, sy0, sx1, sy1 };
}

// ─────────────────────────────────────────────────────────────────────────────
// Warp + finish + composite
// ─────────────────────────────────────────────────────────────────────────────

function smoothstep(a: number, b: number, x: number): number {
  const t = Math.min(1, Math.max(0, (x - a) / (b - a)));
  return t * t * (3 - 2 * t);
}

/** deterministic 2D hash noise, 0..1 */
function noise2(x: number, y: number): number {
  let h = (x * 374761393 + y * 668265263) | 0;
  h = (h ^ (h >> 13)) | 0;
  h = Math.imul(h, 1274126177);
  return ((h ^ (h >> 16)) >>> 0) / 4294967295;
}

const photoDataCache = new WeakMap<BottleAnalysis, ImageData>();

function basePhotoData(a: BottleAnalysis): ImageData {
  let d = photoDataCache.get(a);
  if (!d) {
    d = a.photo.getContext("2d", { willReadFrequently: true })!.getImageData(0, 0, a.width, a.height);
    photoDataCache.set(a, d);
  }
  return d;
}

/**
 * Render the full scene (photo + design) into `canvas` at analysis resolution.
 */
export function renderScene(
  canvas: HTMLCanvasElement,
  a: BottleAnalysis,
  layers: Layer[],
  opts: FinishOptions,
): void {
  canvas.width = a.width;
  canvas.height = a.height;
  const ctx = canvas.getContext("2d")!;

  const surf = buildSurface(a, layers, opts);
  if (!surf) {
    ctx.drawImage(a.photo, 0, 0);
    return;
  }

  const W = a.width;
  let out: ImageData;
  try {
    out = new ImageData(new Uint8ClampedArray(basePhotoData(a).data), W, a.height);
  } catch {
    // tainted photo canvas (no CORS on the image host) — show the photo only
    ctx.drawImage(a.photo, 0, 0);
    return;
  }
  const px = out.data;
  const sdat = surf.data;
  const sw = surf.w;
  const g = surfaceGeom(a);

  // output row range from surface content bounds
  const rowMin = Math.max(a.top, Math.floor(a.top + surf.sy0 - SAG_K * a.rRef - 2));
  const rowMax = Math.min(a.bottom, Math.ceil(a.top + surf.sy1 + 2));

  const finish: Finish = opts.finish;
  const isHolo = finish === "foil" && opts.foil === "holographic";
  const foilBase: [number, number, number] =
    finish === "foil" && opts.foil !== "holographic" ? FOIL_COLORS[opts.foil] : [0, 0, 0];
  const specPower = 13;
  const glassLum = (0.299 * a.glass[0] + 0.587 * a.glass[1] + 0.114 * a.glass[2]) / 255;
  const kraft = finish === "sticker" && opts.substrate === "kraft";
  const shadowOff = Math.max(2, a.rRef * 0.02);

  for (let y = rowMin; y <= rowMax; y++) {
    const l = a.left[y], r = a.right[y];
    if (Number.isNaN(l)) continue;
    const cx = (l + r) / 2;
    const rad = ((r - l) / 2) * EDGE_INSET;
    if (rad < 4) continue;
    const xStart = Math.max(0, Math.ceil(cx - rad));
    const xEnd = Math.min(W - 1, Math.floor(cx + rad));

    for (let x = xStart; x <= xEnd; x++) {
      const u = (x - cx) / rad;
      const au = Math.abs(u);
      if (au >= 0.9995) continue;
      const cosT = Math.sqrt(1 - u * u);
      const theta = Math.asin(u);
      const sy = (y - a.top) + SAG_K * rad * (1 - cosT);
      const sx = g.surfCx + theta * rad;

      if (sx < surf.sx0 || sx > surf.sx1 || sy < surf.sy0 || sy > surf.sy1) continue;

      // ── bilinear sample of the flat design ─────────────────────────────
      const fx = Math.floor(sx), fy = Math.floor(sy);
      const tx = sx - fx, ty = sy - fy;
      const i00 = (fy * sw + fx) * 4;
      const i10 = i00 + 4;
      const i01 = i00 + sw * 4;
      const i11 = i01 + 4;
      const w00 = (1 - tx) * (1 - ty), w10 = tx * (1 - ty), w01 = (1 - tx) * ty, w11 = tx * ty;
      const sa = sdat[i00 + 3] * w00 + sdat[i10 + 3] * w10 + sdat[i01 + 3] * w01 + sdat[i11 + 3] * w11;

      const p = y * W + x;
      const pi = p * 4;
      const lumV = a.lum[p];
      const shadeV = a.shade[p];

      // sticker contact shadow (darkens the bottle around/below the label)
      if (surf.shadow) {
        const shy = Math.max(0, sy - shadowOff);
        const sfy = Math.floor(shy);
        const sh0 = sfy * sw + fx;
        const shty = shy - sfy;
        const shA =
          surf.shadow[sh0] * (1 - tx) * (1 - shty) +
          surf.shadow[sh0 + 1] * tx * (1 - shty) +
          surf.shadow[Math.min(surf.shadow.length - 1, sh0 + sw)] * (1 - tx) * shty +
          surf.shadow[Math.min(surf.shadow.length - 1, sh0 + sw + 1)] * tx * shty;
        const dark = 1 - 0.34 * shA * (1 - Math.min(1, sa / 255)) * cosT;
        if (dark < 1) {
          px[pi] *= dark; px[pi + 1] *= dark; px[pi + 2] *= dark;
        }
      }

      if (sa < 1.5) continue;

      // weighted colour sample (alpha-weighted to avoid dark fringes)
      const aw00 = sdat[i00 + 3] * w00, aw10 = sdat[i10 + 3] * w10,
            aw01 = sdat[i01 + 3] * w01, aw11 = sdat[i11 + 3] * w11;
      const asum = aw00 + aw10 + aw01 + aw11 || 1;
      let sr = (sdat[i00] * aw00 + sdat[i10] * aw10 + sdat[i01] * aw01 + sdat[i11] * aw11) / asum;
      let sg = (sdat[i00 + 1] * aw00 + sdat[i10 + 1] * aw10 + sdat[i01 + 1] * aw01 + sdat[i11 + 1] * aw11) / asum;
      let sb = (sdat[i00 + 2] * aw00 + sdat[i10 + 2] * aw10 + sdat[i01 + 2] * aw01 + sdat[i11 + 2] * aw11) / asum;

      let alpha = sa / 255;
      let or_ = 0, og = 0, ob = 0;

      if (finish === "foil") {
        // ── hot-stamp metallic foil ─────────────────────────────────────
        const refl = (0.299 * sr + 0.587 * sg + 0.114 * sb) / 255;
        const ndl = Math.max(0, Math.cos(theta - a.thetaL));
        let br_: number, bg_: number, bb_: number;
        if (isHolo) {
          // gradient parameter tracks curvature + a diagonal sweep
          const t = Math.min(0.999, Math.max(0,
            0.6 * (0.5 + 0.5 * Math.sin(theta * 2.0)) +
            0.4 * (((sx + sy * 0.7) % (a.rRef * 1.2)) / (a.rRef * 1.2))));
          const seg = t * (HOLO_STOPS.length - 1);
          const si = Math.floor(seg);
          const f = seg - si;
          br_ = HOLO_STOPS[si][0] * (1 - f) + HOLO_STOPS[si + 1][0] * f;
          bg_ = HOLO_STOPS[si][1] * (1 - f) + HOLO_STOPS[si + 1][1] * f;
          bb_ = HOLO_STOPS[si][2] * (1 - f) + HOLO_STOPS[si + 1][2] * f;
        } else {
          br_ = foilBase[0]; bg_ = foilBase[1]; bb_ = foilBase[2];
        }
        const shadeF = (0.52 + 0.38 * refl + 0.34 * ndl) * (0.68 + 0.32 * shadeV);
        const spec = Math.pow(ndl, specPower) * 1.0;
        const env = (0.5 + 0.5 * Math.sin((sy / g.surfH) * 4.7 + 0.4) - 0.5) * 26;
        const sparkle = (noise2(x, y) - 0.5) * 22;
        or_ = br_ * shadeF + spec * 235 + env + sparkle;
        og = bg_ * shadeF + spec * 232 + env + sparkle;
        ob = bb_ * shadeF + spec * 224 + env + sparkle;
        // crisp stamped edge
        alpha = smoothstep(0.30, 0.62, alpha) * 0.985;
      } else if (finish === "silkscreen") {
        // ── silkscreen ink, slightly translucent, fused to the glass ───
        const inkLum = (0.299 * sr + 0.587 * sg + 0.114 * sb) / 255;
        // translucency: blend the ink film toward the vessel colour
        const trans = Math.min(0.55, Math.max(0.22, 0.5 - 0.22 * glassLum));
        let tr: number, tg: number, tb: number;
        if (inkLum > glassLum) {
          // screen
          tr = 255 - ((255 - a.glass[0]) * (255 - sr)) / 255;
          tg = 255 - ((255 - a.glass[1]) * (255 - sg)) / 255;
          tb = 255 - ((255 - a.glass[2]) * (255 - sb)) / 255;
        } else {
          // multiply-ish soft light
          tr = (a.glass[0] * sr) / 255 * 0.55 + sr * 0.45;
          tg = (a.glass[1] * sg) / 255 * 0.55 + sg * 0.45;
          tb = (a.glass[2] * sb) / 255 * 0.55 + sb * 0.45;
        }
        sr = sr * (1 - trans) + tr * trans;
        sg = sg * (1 - trans) + tg * trans;
        sb = sb * (1 - trans) + tb * trans;
        // photo lighting + curvature shading
        const shine = (0.30 + 0.70 * shadeV) * Math.pow(cosT, 0.35);
        const grain = 1 + (noise2(x, y) - 0.5) * 0.05; // screen-mesh grain
        or_ = sr * shine * grain;
        og = sg * shine * grain;
        ob = sb * shine * grain;
        alpha *= 0.94;
      } else {
        // ── sticker / printed label ─────────────────────────────────────
        let grain = 1 + (noise2(x, y) - 0.5) * (kraft ? 0.10 : 0.035);
        if (kraft) grain *= 1 + (noise2(0, y) - 0.5) * 0.05; // paper fibre streaks
        const shine = (0.42 + 0.58 * shadeV) * Math.pow(cosT, 0.28);
        or_ = sr * shine * grain;
        og = sg * shine * grain;
        ob = sb * shine * grain;
      }

      // fade out at the silhouette edge (wrap-around)
      alpha *= 1 - smoothstep(0.965, 0.9995, au);

      // ── glass glints back on top of the print ────────────────────────
      const glint = smoothstep(0.72, 0.985, lumV) * (finish === "sticker" ? 0.55 : 0.8);
      if (glint > 0) {
        or_ = or_ * (1 - glint) + px[pi] * glint;
        og = og * (1 - glint) + px[pi + 1] * glint;
        ob = ob * (1 - glint) + px[pi + 2] * glint;
      }

      // composite
      const ia = 1 - alpha;
      px[pi] = px[pi] * ia + Math.min(255, Math.max(0, or_)) * alpha;
      px[pi + 1] = px[pi + 1] * ia + Math.min(255, Math.max(0, og)) * alpha;
      px[pi + 2] = px[pi + 2] * ia + Math.min(255, Math.max(0, ob)) * alpha;
    }
  }

  ctx.putImageData(out, 0, 0);
}

/** Dashed outline of the selected layer, drawn in canvas space. */
export function drawSelection(
  ctx: CanvasRenderingContext2D,
  a: BottleAnalysis,
  layer: Layer,
  scale: number,
): void {
  const g = surfaceGeom(a);
  const corners = layerCorners(layer, g);
  ctx.save();
  ctx.scale(scale, scale);
  ctx.beginPath();
  const N = 7; // samples per edge so the outline follows the curve
  for (let e = 0; e < 4; e++) {
    const [ax, ay] = corners[e];
    const [bx, by] = corners[(e + 1) % 4];
    for (let i = 0; i <= N; i++) {
      const t = i / N;
      const pt = surfaceToCanvas(a, ax + (bx - ax) * t, ay + (by - ay) * t);
      if (e === 0 && i === 0) ctx.moveTo(pt.x, pt.y);
      else ctx.lineTo(pt.x, pt.y);
    }
  }
  ctx.closePath();
  ctx.strokeStyle = "rgba(255,255,255,0.85)";
  ctx.lineWidth = 1.6 / scale;
  ctx.setLineDash([6 / scale, 5 / scale]);
  ctx.stroke();
  ctx.setLineDash([]);
  ctx.restore();
}

// ─────────────────────────────────────────────────────────────────────────────
// Artwork preparation
// ─────────────────────────────────────────────────────────────────────────────

/**
 * Prepare an uploaded logo: if it has no transparency and sits on a plain
 * near-white background (a JPG logo), knock the background out with a soft
 * falloff so it prints like real artwork rather than a white box.
 */
export function prepareArtwork(img: HTMLImageElement): HTMLImageElement | HTMLCanvasElement {
  const w = img.naturalWidth, h = img.naturalHeight;
  if (!w || !h) return img;
  const c = document.createElement("canvas");
  const MAX = 1400;
  const k = Math.min(1, MAX / Math.max(w, h));
  c.width = Math.round(w * k);
  c.height = Math.round(h * k);
  const ctx = c.getContext("2d", { willReadFrequently: true })!;
  ctx.imageSmoothingQuality = "high";
  ctx.drawImage(img, 0, 0, c.width, c.height);
  let d: ImageData;
  try {
    d = ctx.getImageData(0, 0, c.width, c.height);
  } catch {
    return img;
  }
  const px = d.data;

  // any real transparency? then it's already a cut-out
  let transparent = 0;
  for (let i = 3; i < px.length; i += 4 * 97) if (px[i] < 250) transparent++;
  if (transparent > 2) return c;

  // sample corners — only knock out when they're all near-white
  const corner = (x: number, y: number) => {
    const i = (y * c.width + x) * 4;
    return (px[i] + px[i + 1] + px[i + 2]) / 3;
  };
  const cs = [corner(1, 1), corner(c.width - 2, 1), corner(1, c.height - 2), corner(c.width - 2, c.height - 2)];
  if (Math.min(...cs) < 228) return c;

  for (let i = 0; i < px.length; i += 4) {
    const lum = (px[i] + px[i + 1] + px[i + 2]) / 3;
    if (lum > 216) {
      const t = Math.min(1, (lum - 216) / 30);
      px[i + 3] = Math.round(px[i + 3] * (1 - t * t));
    }
  }
  ctx.putImageData(d, 0, 0);
  return c;
}
