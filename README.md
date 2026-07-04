# Bottle Mockup Studio

Photoreal packaging mockups, entirely in the browser. Pick a sample bottle or
upload a product photo, drop in a logo / label / text, choose a real print
finish — silk-screen ink, hot-stamp foil (gold / silver / copper / rose gold /
holographic) or a printed sticker — and download the mockup as a PNG.

No mockup templates, no server rendering, no third-party tools: the engine
reads the *actual* product photo (silhouette, per-row radius, key light,
ambient level, glass tone) and wraps the artwork onto it with a true
cylindrical projection, shaded by the photo's own light and re-lit by its real
specular glints.

> Extracted from the BDP monorepo (staged there as `BDP.MockupStudio/`).
> The full product plan and roadmap live in
> `bdp-management/docs/visualiser-standalone.md`; the BDP storefront's
> `/customise` page runs a copy of this engine and will switch to consuming
> `@bdp/mockup-engine` from here.

## Layout

```
packages/engine   @bdp/mockup-engine — pure TypeScript, ZERO runtime deps
apps/studio       the product — Next.js app consuming the engine
qa                headless visual QA (asset generation + Playwright flows)
```

## Run it

```bash
npm install          # workspace root (this folder)
npm run dev          # builds the engine, starts the studio on :3000
npm run build        # engine (tsc) + studio (next build)
```

## Photo sources

The studio ships three ways to get a product photo, all implementing the
`PhotoSource` interface (`apps/studio/src/sources/photoSource.ts`):

| Source | Notes |
|--------|-------|
| Sample bottles | bundled in `apps/studio/public/demo/`, regenerate with `qa/gen-demo.js` |
| Your photo | any upload; best on a plain background, bottle upright |
| BDP catalogue | set `NEXT_PUBLIC_BDP_API_URL` (e.g. `https://bdp-api-production.up.railway.app`); hidden otherwise |

Cross-origin photos must be served with CORS headers or the canvas taints:
analysis falls back to an approximate silhouette and PNG download is disabled.

## QA

```bash
cd qa
node gen-demo.js     # regenerate demo bottles + the QA logo
node e2e.js          # full flow → shot-*.png (all finishes, text, drag)
```

Playwright must be resolvable; in the BDP remote environment run with
`NODE_PATH=/opt/node22/lib/node_modules`.

## Engine API (short version)

```ts
import { analyzeBottle, renderScene, prepareArtwork } from "@bdp/mockup-engine";

const analysis = analyzeBottle(photoImg, 880, 1240); // silhouette + lighting
renderScene(canvas, analysis, layers, {              // warp + finish + light
  finish: "foil", foil: "gold", ink: "original", substrate: "gloss_white",
});
```

Layers are placed in normalised surface units (arc length ÷ reference radius,
0..1 of bottle height) so designs survive bottle switches and resolution
changes — see `packages/engine/src/types.ts`. Interaction helpers
(`pointerToSurface`, `surfaceToCanvas`, `pointInLayer`, `drawSelection`) map
between screen pixels and the unrolled bottle surface.

## Roadmap

v0.2 generalise (cans/jars/tubes, flat products, save/load designs) ·
v0.3 supplier pack (print-ready flat artwork at mm/dpi, port of
`BDP.MockupGen/supplier_pack.py`) · v0.4 share links, brand kits, embed widget.
