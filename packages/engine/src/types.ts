// Shared types for the bottle design visualiser.
//
// Coordinate system notes
// ───────────────────────
// The bottle photo is drawn contain-fit onto an internal canvas (W×H px).
// From it we detect, per canvas row, the bottle's left/right silhouette
// edges. The visible bottle surface is treated as an unrolled sheet — the
// "surface" — whose horizontal axis is arc length along the bottle wall
// and whose vertical axis matches the canvas rows.
//
// Layers store their placement in *normalised* surface units so a design
// survives switching bottles and re-rendering at other resolutions:
//   u      — layer centre, arc length from the bottle's front seam ÷ rRef
//   yFrac  — layer centre, 0..1 between the bottle's top and bottom rows
//   w      — layer width as arc length ÷ rRef
// where rRef is the bottle's reference (maximum body) radius in canvas px.

export type Finish = "silkscreen" | "foil" | "sticker";

export type FoilType = "gold" | "silver" | "copper" | "rose_gold" | "holographic";

export type Substrate = "gloss_white" | "matte_white" | "kraft" | "clear";

/** Silkscreen ink treatment: keep the artwork's colours or flatten to one ink. */
export type InkMode = "original" | "white" | "black" | "gold";

export interface LayerBase {
  id: string;
  u: number;
  yFrac: number;
  w: number;
  /** rotation in radians, applied on the unrolled surface */
  rotation: number;
}

export interface ImageLayer extends LayerBase {
  kind: "image";
  /** original upload (kept so ink recolouring can be re-derived) */
  source: HTMLImageElement | HTMLCanvasElement;
  /** height ÷ width of the artwork */
  aspect: number;
}

export interface TextLayer extends LayerBase {
  kind: "text";
  text: string;
  fontFamily: string;
  fontWeight: number;
  /** extra letter-spacing in em */
  tracking: number;
  color: string;
}

export type Layer = ImageLayer | TextLayer;

export interface FinishOptions {
  finish: Finish;
  foil: FoilType;
  ink: InkMode;
  substrate: Substrate;
}

/** Result of analysing one product photo at internal resolution. */
export interface BottleAnalysis {
  ok: boolean;
  width: number;
  height: number;
  /** the photo composited contain-fit at internal resolution */
  photo: HTMLCanvasElement;
  /** photo rect within the canvas */
  dx: number;
  dy: number;
  dw: number;
  dh: number;
  /** per-row silhouette edges in canvas x (NaN where no bottle) */
  left: Float32Array;
  right: Float32Array;
  /** first / last canvas row containing bottle */
  top: number;
  bottom: number;
  /** reference radius (max half-width of the body) in canvas px */
  rRef: number;
  /** per-pixel luminance 0..1 at canvas resolution */
  lum: Float32Array;
  /** blurred luminance normalised around the bottle's mean (≈0.3..1.9) */
  shade: Float32Array;
  /** median bottle colour (0..255) used for ink translucency */
  glass: [number, number, number];
  /** key light direction as an angle around the bottle axis, radians */
  thetaL: number;
  /** 0..1 ambient light level inside the silhouette */
  ambient: number;
}
