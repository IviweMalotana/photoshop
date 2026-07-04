// @bdp/mockup-engine — public API.
//
// The engine is pure TypeScript over the browser 2D canvas: no dependencies,
// no server, no WebGL. Feed it a product photo, get back a physically
// grounded analysis of the bottle (silhouette, lighting), then render flat
// artwork wrapped onto it in a chosen print finish.

export { analyzeBottle } from "./analysis";
export {
  drawSelection,
  FOIL_COLORS,
  INK_COLORS,
  layerAspect,
  layerCorners,
  pointerToSurface,
  pointInLayer,
  prepareArtwork,
  renderScene,
  surfaceGeom,
  surfaceToCanvas,
} from "./render";
export type { SurfaceGeom } from "./render";
export type {
  BottleAnalysis,
  Finish,
  FinishOptions,
  FoilType,
  ImageLayer,
  InkMode,
  Layer,
  LayerBase,
  Substrate,
  TextLayer,
} from "./types";
