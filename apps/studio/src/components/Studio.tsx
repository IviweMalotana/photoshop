"use client";

// The Mockup Studio — pick a product photo (sample, upload, or a connected
// catalogue), drop a logo / label / text on it and see it rendered in the
// chosen print finish. All rendering happens in @bdp/mockup-engine.

import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import {
  analyzeBottle,
  drawSelection,
  INK_COLORS,
  pointerToSurface,
  pointInLayer,
  prepareArtwork,
  renderScene,
  surfaceGeom,
} from "@bdp/mockup-engine";
import type {
  BottleAnalysis,
  FinishOptions,
  FoilType,
  ImageLayer,
  InkMode,
  Layer,
  Substrate,
  TextLayer,
} from "@bdp/mockup-engine";
import type { PhotoItem, PhotoSource } from "@/sources/photoSource";
import { demoBottles } from "@/sources/demoBottles";
import { bdpCatalogue } from "@/sources/bdpCatalogue";

// internal render resolution (CSS downscales it — that's our anti-aliasing)
const IW = 880;
const IH = 1240;

const SOURCES: PhotoSource[] = [demoBottles, ...(bdpCatalogue ? [bdpCatalogue] : [])];
const UPLOAD_TAB = "__upload__";

const FONTS = [
  { label: "Elegant serif", value: "Cormorant, Georgia, serif" },
  { label: "Classic serif", value: '"Playfair Display", Georgia, serif' },
  { label: "Modern sans", value: '"DM Sans", system-ui, sans-serif' },
  { label: "Clean sans", value: "Inter, Helvetica, sans-serif" },
];

const TEXT_COLORS = ["#F4F1EC", "#211E1A", "#C9A227", "#2E4A3B", "#6B2E39"];

const FOILS: { value: FoilType; label: string; swatch: string }[] = [
  { value: "gold", label: "Gold", swatch: "linear-gradient(135deg,#8a6a1c,#e8c96a 45%,#fdf3c8 55%,#c9a227)" },
  { value: "silver", label: "Silver", swatch: "linear-gradient(135deg,#8f9296,#d9dcdf 45%,#ffffff 55%,#b9bcc0)" },
  { value: "copper", label: "Copper", swatch: "linear-gradient(135deg,#7d4a20,#d98a45 45%,#f7c898 55%,#b87333)" },
  { value: "rose_gold", label: "Rose gold", swatch: "linear-gradient(135deg,#8f545e,#d9909b 45%,#f7d3d8 55%,#b76e79)" },
  { value: "holographic", label: "Holographic", swatch: "linear-gradient(135deg,#ff4094,#9440ff,#40c8ff,#40ffa0,#ffe040)" },
];

const INKS: { value: InkMode; label: string; swatch: string }[] = [
  { value: "original", label: "Artwork colours", swatch: "conic-gradient(#e66,#ec6,#6c8,#68c,#e66)" },
  { value: "white", label: "White ink", swatch: "#F4F1EC" },
  { value: "black", label: "Black ink", swatch: "#211E1A" },
  { value: "gold", label: "Gold ink", swatch: INK_COLORS.gold },
];

const SUBSTRATES: { value: Substrate; label: string; swatch: string }[] = [
  { value: "gloss_white", label: "Gloss white", swatch: "linear-gradient(135deg,#fff,#e9e7e2)" },
  { value: "matte_white", label: "Matte white", swatch: "#F0EDE7" },
  { value: "kraft", label: "Kraft", swatch: "#C2A173" },
  { value: "clear", label: "Clear", swatch: "repeating-linear-gradient(45deg,#3a3530 0 6px,#2a2723 6px 12px)" },
];

let idCounter = 0;
const nextId = () => `layer-${++idCounter}`;

const inputStyle: React.CSSProperties = {
  width: "100%", padding: "10px 14px",
  background: "var(--panel)", border: "1px solid var(--border)",
  borderRadius: 2, color: "var(--ink)", fontSize: 14, outline: "none",
};

const sectionLabel: React.CSSProperties = {
  color: "var(--accent)", fontSize: 11, textTransform: "uppercase",
  letterSpacing: "0.15em", marginBottom: 10,
};

const smallLabel: React.CSSProperties = {
  color: "var(--ink-dim)", fontSize: 10, textTransform: "uppercase",
  letterSpacing: "0.12em", marginBottom: 4,
};

function Swatch({ active, background, title, onClick }: {
  active: boolean; background: string; title: string; onClick: () => void;
}) {
  return (
    <button
      onClick={onClick}
      title={title}
      aria-label={title}
      style={{
        width: 34, height: 34, borderRadius: "50%", cursor: "pointer",
        background,
        border: active ? "2px solid var(--ink)" : "2px solid var(--border)",
        outline: active ? "2px solid var(--accent)" : "none",
        outlineOffset: 1, padding: 0, flexShrink: 0,
      }}
    />
  );
}

export default function Studio() {
  // ── photo selection ────────────────────────────────────────────────────
  const [tab, setTab] = useState<string>(SOURCES[0].id);
  const [items, setItems] = useState<PhotoItem[]>([]);
  const [query, setQuery] = useState("");
  const [listLoading, setListLoading] = useState(false);
  const [photoName, setPhotoName] = useState<string | null>(null);
  const [imgLoading, setImgLoading] = useState(false);

  // ── design state ───────────────────────────────────────────────────────
  const [analysis, setAnalysis] = useState<BottleAnalysis | null>(null);
  const [layers, setLayers] = useState<Layer[]>([]);
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const [opts, setOpts] = useState<FinishOptions>({
    finish: "silkscreen", foil: "gold", ink: "original", substrate: "gloss_white",
  });

  const canvasRef = useRef<HTMLCanvasElement>(null);

  const selected = useMemo(
    () => layers.find((l) => l.id === selectedId) ?? null,
    [layers, selectedId],
  );

  const activeSource = SOURCES.find((s) => s.id === tab) ?? null;

  // list items for the active source
  useEffect(() => {
    if (!activeSource) return;
    let stale = false;
    setListLoading(true);
    activeSource.list(query)
      .then((r) => { if (!stale) setItems(r); })
      .catch(() => { if (!stale) setItems([]); })
      .finally(() => { if (!stale) setListLoading(false); });
    return () => { stale = true; };
  }, [activeSource, query]);

  // ── photo loading + analysis (generation-guarded) ─────────────────────
  const loadGen = useRef(0);
  const loadPhoto = useCallback((url: string, name: string) => {
    const gen = ++loadGen.current;
    setImgLoading(true);
    const img = new window.Image();
    if (!url.startsWith("blob:")) img.crossOrigin = "anonymous";
    img.onload = () => {
      if (loadGen.current !== gen) return;
      setAnalysis(analyzeBottle(img, IW, IH));
      setPhotoName(name);
      setImgLoading(false);
      if (url.startsWith("blob:")) URL.revokeObjectURL(url);
    };
    img.onerror = () => { if (loadGen.current === gen) setImgLoading(false); };
    img.src = url;
  }, []);

  const pickItem = useCallback((item: PhotoItem) => {
    if (!activeSource) return;
    setImgLoading(true);
    activeSource.resolve(item)
      .then((url) => loadPhoto(url, item.name))
      .catch(() => setImgLoading(false));
  }, [activeSource, loadPhoto]);

  function handlePhotoFile(e: React.ChangeEvent<HTMLInputElement>) {
    const f = e.target.files?.[0];
    if (!f) return;
    loadPhoto(URL.createObjectURL(f), f.name.replace(/\.[^.]+$/, ""));
    e.target.value = "";
  }

  // ── layer management ───────────────────────────────────────────────────
  const bodyCentreYFrac = useCallback((a: BottleAnalysis | null): number => {
    if (!a) return 0.55;
    // centre of the label panel: the longest run of rows at the bottle's
    // typical (median) body width — max width would be skewed by shoulder
    // bumps or the residue of the floor shadow
    const ws: number[] = [];
    for (let y = a.top; y <= a.bottom; y++) {
      const w = a.right[y] - a.left[y];
      if (!Number.isNaN(w)) ws.push(w);
    }
    ws.sort((p, q) => p - q);
    const medW = ws[ws.length >> 1] ?? 0;
    let runStart = -1, bestStart = -1, bestLen = 0;
    for (let y = a.top; y <= a.bottom + 1; y++) {
      const wide = y <= a.bottom && Math.abs(a.right[y] - a.left[y] - medW) <= medW * 0.08;
      if (wide) { if (runStart < 0) runStart = y; }
      else if (runStart >= 0) {
        if (y - runStart > bestLen) { bestLen = y - runStart; bestStart = runStart; }
        runStart = -1;
      }
    }
    if (bestStart < 0) return 0.55;
    const yFrac = (bestStart + bestLen / 2 - a.top) / (a.bottom - a.top);
    return Math.min(0.82, Math.max(0.18, yFrac));
  }, []);

  function handleLogoFile(e: React.ChangeEvent<HTMLInputElement>) {
    const f = e.target.files?.[0];
    if (!f) return;
    const url = URL.createObjectURL(f);
    const img = new window.Image();
    img.onload = () => {
      const art = prepareArtwork(img);
      const aspect = (("naturalHeight" in art ? art.naturalHeight : art.height) || 1) /
                     (("naturalWidth" in art ? art.naturalWidth : art.width) || 1);
      const layer: ImageLayer = {
        id: nextId(), kind: "image", source: art, aspect,
        u: 0, yFrac: bodyCentreYFrac(analysis), w: 1.05, rotation: 0,
      };
      setLayers((ls) => [...ls.filter((l) => l.kind !== "image"), layer]);
      setSelectedId(layer.id);
      URL.revokeObjectURL(url);
    };
    img.src = url;
    e.target.value = "";
  }

  function addTextLayer() {
    // stack new text just below whatever is already on the bottle
    let yFrac = bodyCentreYFrac(analysis);
    if (layers.length > 0 && analysis) {
      const g = surfaceGeom(analysis);
      let lowest = 0;
      for (const l of layers) {
        const h = (l.w * g.rRef * (l.kind === "image" ? l.aspect : 0.28)) / g.surfH;
        lowest = Math.max(lowest, l.yFrac + h / 2);
      }
      yFrac = Math.min(0.9, lowest + 0.055);
    }
    const layer: TextLayer = {
      id: nextId(), kind: "text", text: "YOUR BRAND",
      fontFamily: FONTS[0].value, fontWeight: 500, tracking: 0.08,
      color: "#F4F1EC",
      u: 0, yFrac, w: 0.85, rotation: 0,
    };
    if (typeof document !== "undefined" && document.fonts?.load) {
      FONTS.forEach((f) => { document.fonts.load(`500 100px ${f.value}`).catch(() => {}); });
    }
    setLayers((ls) => [...ls, layer]);
    setSelectedId(layer.id);
  }

  const updateSelected = useCallback((patch: Partial<Layer>) => {
    setLayers((ls) => ls.map((l) => (l.id === selectedId ? { ...l, ...patch } as Layer : l)));
  }, [selectedId]);

  function removeLayer(id: string) {
    setLayers((ls) => ls.filter((l) => l.id !== id));
    setSelectedId((s) => (s === id ? null : s));
  }

  // ── rendering ──────────────────────────────────────────────────────────
  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    const raf = requestAnimationFrame(() => {
      if (!analysis) {
        canvas.width = IW; canvas.height = IH;
        const ctx = canvas.getContext("2d")!;
        ctx.fillStyle = "#2A2723";
        ctx.fillRect(0, 0, IW, IH);
        ctx.fillStyle = "rgba(201,184,168,0.35)";
        ctx.font = "26px sans-serif";
        ctx.textAlign = "center";
        ctx.fillText("Choose a bottle to begin", IW / 2, IH / 2 - 16);
        ctx.font = "22px sans-serif";
        ctx.fillStyle = "rgba(201,184,168,0.22)";
        ctx.fillText("then add your logo or label", IW / 2, IH / 2 + 24);
        return;
      }
      renderScene(canvas, analysis, layers, opts);
      const sel = layers.find((l) => l.id === selectedId);
      if (sel) drawSelection(canvas.getContext("2d")!, analysis, sel, 1);
      if (layers.length === 0) {
        const ctx = canvas.getContext("2d")!;
        const g = surfaceGeom(analysis);
        const y = analysis.top + g.surfH * 0.5;
        ctx.save();
        ctx.strokeStyle = "rgba(255,255,255,0.35)";
        ctx.setLineDash([8, 7]);
        ctx.lineWidth = 2;
        const w = analysis.rRef * 1.1, h = analysis.rRef * 0.8;
        const cx = (analysis.left[Math.round(y)] + analysis.right[Math.round(y)]) / 2 || IW / 2;
        ctx.strokeRect(cx - w / 2, y - h / 2, w, h);
        ctx.fillStyle = "rgba(255,255,255,0.4)";
        ctx.font = "22px sans-serif";
        ctx.textAlign = "center";
        ctx.fillText("YOUR DESIGN HERE", cx, y + 8);
        ctx.restore();
      }
    });
    return () => cancelAnimationFrame(raf);
  }, [analysis, layers, opts, selectedId]);

  // ── pointer interaction (drag / pinch / wheel) ─────────────────────────
  const pointers = useRef(new Map<number, { x: number; y: number }>());
  const drag = useRef<{
    id: string; du: number; dyFrac: number;
    pinchDist?: number; pinchW?: number; pinchAngle?: number; pinchRot?: number;
  } | null>(null);

  const toCanvas = (e: { clientX: number; clientY: number }) => {
    const canvas = canvasRef.current!;
    const rect = canvas.getBoundingClientRect();
    return {
      x: ((e.clientX - rect.left) / rect.width) * canvas.width,
      y: ((e.clientY - rect.top) / rect.height) * canvas.height,
    };
  };

  function onPointerDown(e: React.PointerEvent<HTMLCanvasElement>) {
    if (!analysis) return;
    (e.target as HTMLElement).setPointerCapture(e.pointerId);
    const pt = toCanvas(e);
    pointers.current.set(e.pointerId, pt);

    if (pointers.current.size === 2 && drag.current) {
      const [a, b] = [...pointers.current.values()];
      const layer = layers.find((l) => l.id === drag.current!.id);
      if (layer) {
        drag.current.pinchDist = Math.hypot(b.x - a.x, b.y - a.y);
        drag.current.pinchW = layer.w;
        drag.current.pinchAngle = Math.atan2(b.y - a.y, b.x - a.x);
        drag.current.pinchRot = layer.rotation;
      }
      return;
    }

    const sp = pointerToSurface(analysis, pt.x, pt.y);
    if (!sp) { setSelectedId(null); return; }
    const g = surfaceGeom(analysis);
    const hit = [...layers].reverse().find((l) => pointInLayer(l, g, sp.sx, sp.sy));
    if (!hit) { setSelectedId(null); return; }
    setSelectedId(hit.id);
    drag.current = {
      id: hit.id,
      du: (sp.sx - g.surfCx) / g.rRef - hit.u,
      dyFrac: sp.sy / g.surfH - hit.yFrac,
    };
  }

  function onPointerMove(e: React.PointerEvent<HTMLCanvasElement>) {
    if (!analysis || !drag.current) return;
    const pt = toCanvas(e);
    pointers.current.set(e.pointerId, pt);
    const g = surfaceGeom(analysis);
    const d = drag.current;

    if (pointers.current.size >= 2 && d.pinchDist) {
      const [a, b] = [...pointers.current.values()];
      const dist = Math.hypot(b.x - a.x, b.y - a.y);
      const ang = Math.atan2(b.y - a.y, b.x - a.x);
      setLayers((ls) => ls.map((l) => l.id === d.id ? {
        ...l,
        w: Math.min(2.6, Math.max(0.12, (d.pinchW ?? l.w) * (dist / (d.pinchDist || 1)))),
        rotation: (d.pinchRot ?? l.rotation) + (ang - (d.pinchAngle ?? ang)),
      } : l));
      return;
    }

    const sp = pointerToSurface(analysis, pt.x, pt.y);
    if (!sp) return;
    const u = Math.min(1.5, Math.max(-1.5, (sp.sx - g.surfCx) / g.rRef - d.du));
    const yFrac = Math.min(0.98, Math.max(0.02, sp.sy / g.surfH - d.dyFrac));
    setLayers((ls) => ls.map((l) => (l.id === d.id ? { ...l, u, yFrac } : l)));
  }

  function onPointerUp(e: React.PointerEvent<HTMLCanvasElement>) {
    pointers.current.delete(e.pointerId);
    if (pointers.current.size === 0) drag.current = null;
    else if (drag.current) drag.current.pinchDist = undefined;
  }

  // wheel-to-resize needs a non-passive listener to preventDefault
  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    const onWheel = (e: WheelEvent) => {
      if (!selectedId) return;
      e.preventDefault();
      const k = e.deltaY < 0 ? 1.05 : 0.952;
      setLayers((ls) => ls.map((l) =>
        l.id === selectedId ? { ...l, w: Math.min(2.6, Math.max(0.12, l.w * k)) } : l));
    };
    canvas.addEventListener("wheel", onWheel, { passive: false });
    return () => canvas.removeEventListener("wheel", onWheel);
  }, [selectedId]);

  // ── download ───────────────────────────────────────────────────────────
  const [downloadError, setDownloadError] = useState(false);
  function downloadMockup() {
    if (!analysis) return;
    try {
      const tmp = document.createElement("canvas");
      renderScene(tmp, analysis, layers, opts);
      const a = document.createElement("a");
      const slug = (photoName ?? "bottle").toLowerCase().replace(/[^a-z0-9]+/g, "-");
      a.download = `mockup-${slug}.png`;
      a.href = tmp.toDataURL("image/png");
      a.click();
      setDownloadError(false);
    } catch {
      setDownloadError(true);
    }
  }

  const selectedText = selected?.kind === "text" ? selected : null;

  const tabStyle = (active: boolean): React.CSSProperties => ({
    padding: "9px 14px", fontSize: 12, borderRadius: 2, cursor: "pointer",
    background: active ? "var(--accent)" : "var(--panel)",
    color: active ? "#1C1A17" : "var(--ink-dim)",
    border: "1px solid var(--border)", fontWeight: active ? 600 : 400,
  });

  // ─────────────────────────────────────────────────────────────────────
  return (
    <div className="studio-grid">
      <div style={{ display: "grid", gap: 28 }}>

        {/* 1 — product photo */}
        <div>
          <p style={sectionLabel}>1 · Choose a bottle</p>
          <div style={{ display: "flex", gap: 8, marginBottom: 12, flexWrap: "wrap" }}>
            {SOURCES.map((s) => (
              <button key={s.id} style={tabStyle(tab === s.id)} onClick={() => { setTab(s.id); setQuery(""); }}>
                {s.label}
              </button>
            ))}
            <button style={tabStyle(tab === UPLOAD_TAB)} onClick={() => setTab(UPLOAD_TAB)}>
              Your photo
            </button>
          </div>

          {tab === UPLOAD_TAB ? (
            <label style={{
              display: "flex", flexDirection: "column", alignItems: "center", gap: 6,
              padding: "22px 12px", border: "2px dashed var(--border)", borderRadius: 2, cursor: "pointer",
            }}>
              <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="var(--accent)" strokeWidth="1.5">
                <path d="M21 15v4a2 2 0 01-2 2H5a2 2 0 01-2-2v-4" /><polyline points="17 8 12 3 7 8" /><line x1="12" y1="3" x2="12" y2="15" />
              </svg>
              <span style={{ color: "var(--ink-dim)", fontSize: 12, textAlign: "center" }}>
                Upload your product photo — plain background, bottle upright
              </span>
              <input type="file" accept="image/*" onChange={handlePhotoFile} className="hidden" />
            </label>
          ) : (
            <>
              {items.length > 6 && (
                <input
                  style={{ ...inputStyle, marginBottom: 10 }}
                  placeholder="Search…"
                  value={query}
                  onChange={(e) => setQuery(e.target.value)}
                />
              )}
              {listLoading && <p style={{ color: "var(--ink-dim)", fontSize: 12 }}>Loading…</p>}
              <div style={{ display: "grid", gridTemplateColumns: "repeat(3, 1fr)", gap: 8 }}>
                {items.map((item) => (
                  <button
                    key={item.id}
                    onClick={() => pickItem(item)}
                    title={item.name}
                    style={{
                      padding: 8, borderRadius: 2, cursor: "pointer", textAlign: "center",
                      background: photoName === item.name ? "#3A3530" : "var(--panel)",
                      border: photoName === item.name ? "1px solid var(--accent)" : "1px solid var(--border)",
                      color: "var(--ink-dim)", fontSize: 11,
                    }}
                  >
                    {item.thumbUrl && (
                      /* eslint-disable-next-line @next/next/no-img-element */
                      <img src={item.thumbUrl} alt="" style={{ width: "100%", aspectRatio: "3/4", objectFit: "contain", background: "#232019", borderRadius: 2, marginBottom: 6 }} />
                    )}
                    {item.name}
                  </button>
                ))}
              </div>
            </>
          )}
          {imgLoading && <p style={{ color: "var(--ink-dim)", fontSize: 12, marginTop: 8 }}>Reading the bottle&apos;s shape and lighting…</p>}
          {analysis && !imgLoading && (
            <p style={{ color: "var(--accent)", fontSize: 12, marginTop: 8 }}>
              {photoName} — {analysis.ok ? "surface mapped ✓" : "using approximate surface"}
            </p>
          )}
        </div>

        {/* 2 — artwork */}
        <div>
          <p style={sectionLabel}>2 · Add your artwork</p>
          <div style={{ display: "flex", gap: 8 }}>
            <label style={{
              flex: 1, display: "flex", flexDirection: "column", alignItems: "center", gap: 6,
              padding: "18px 10px", border: "2px dashed var(--border)", borderRadius: 2, cursor: "pointer",
            }}>
              <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="var(--accent)" strokeWidth="1.5">
                <path d="M21 15v4a2 2 0 01-2 2H5a2 2 0 01-2-2v-4" /><polyline points="17 8 12 3 7 8" /><line x1="12" y1="3" x2="12" y2="15" />
              </svg>
              <span style={{ color: "var(--ink-dim)", fontSize: 12, textAlign: "center" }}>
                {layers.some((l) => l.kind === "image") ? "Replace logo" : "Upload logo or label"}
              </span>
              <input type="file" accept=".png,.svg,.jpg,.jpeg,.webp,image/*" onChange={handleLogoFile} className="hidden" />
            </label>
            <button
              onClick={addTextLayer}
              style={{
                flex: 1, display: "flex", flexDirection: "column", alignItems: "center", justifyContent: "center", gap: 6,
                padding: "18px 10px", background: "none", border: "2px dashed var(--border)", borderRadius: 2,
                cursor: "pointer", color: "var(--ink-dim)", fontSize: 12,
              }}
            >
              <span style={{ fontFamily: "var(--font-display)", fontSize: 22, color: "var(--accent)", lineHeight: 1 }}>Aa</span>
              Add text
            </button>
          </div>

          {layers.length > 0 && (
            <div style={{ display: "flex", flexWrap: "wrap", gap: 6, marginTop: 10 }}>
              {layers.map((l) => (
                <span key={l.id} style={{
                  display: "inline-flex", alignItems: "center", gap: 6,
                  padding: "5px 8px 5px 10px", borderRadius: 2, fontSize: 12,
                  background: selectedId === l.id ? "var(--accent)" : "var(--panel)",
                  color: selectedId === l.id ? "#1C1A17" : "var(--ink-dim)",
                  border: "1px solid var(--border)", cursor: "pointer",
                }} onClick={() => setSelectedId(l.id)}>
                  {l.kind === "image" ? "Logo" : `“${l.text.slice(0, 14)}${l.text.length > 14 ? "…" : ""}”`}
                  <button
                    onClick={(e) => { e.stopPropagation(); removeLayer(l.id); }}
                    aria-label="Remove layer"
                    style={{ background: "none", border: "none", cursor: "pointer", color: "inherit", fontSize: 14, lineHeight: 1, padding: 0 }}
                  >×</button>
                </span>
              ))}
            </div>
          )}

          {selectedText && (
            <div style={{ marginTop: 12, display: "grid", gap: 8 }}>
              <input
                style={inputStyle}
                value={selectedText.text}
                onChange={(e) => updateSelected({ text: e.target.value })}
                placeholder="Your text"
                maxLength={40}
              />
              <div style={{ display: "flex", gap: 8 }}>
                <select
                  value={selectedText.fontFamily}
                  onChange={(e) => updateSelected({ fontFamily: e.target.value })}
                  style={{ ...inputStyle, flex: 1, padding: "8px 10px", fontSize: 13 }}
                >
                  {FONTS.map((f) => <option key={f.value} value={f.value}>{f.label}</option>)}
                </select>
                <div style={{ display: "flex", gap: 6, alignItems: "center" }}>
                  {TEXT_COLORS.map((c) => (
                    <Swatch key={c} active={selectedText.color === c} background={c} title={c}
                      onClick={() => updateSelected({ color: c })} />
                  ))}
                </div>
              </div>
            </div>
          )}

          {selected && (
            <div style={{ marginTop: 12, display: "grid", gap: 8 }}>
              <div>
                <div style={smallLabel}>Size</div>
                <input type="range" min={0.12} max={2.2} step={0.01} value={selected.w}
                  onChange={(e) => updateSelected({ w: parseFloat(e.target.value) })}
                  style={{ width: "100%" }} aria-label="Artwork size" />
              </div>
              <div>
                <div style={smallLabel}>Rotation</div>
                <input type="range" min={-0.6} max={0.6} step={0.01} value={selected.rotation}
                  onChange={(e) => updateSelected({ rotation: parseFloat(e.target.value) })}
                  style={{ width: "100%" }} aria-label="Artwork rotation" />
              </div>
            </div>
          )}
        </div>

        {/* 3 — technique */}
        <div>
          <p style={sectionLabel}>3 · Print technique</p>
          <div style={{ display: "grid", gridTemplateColumns: "repeat(3, 1fr)", gap: 8 }}>
            {([
              { value: "silkscreen", label: "Silk screen", hint: "ink on glass" },
              { value: "foil", label: "Hot stamp", hint: "metallic foil" },
              { value: "sticker", label: "Label", hint: "printed sticker" },
            ] as const).map((f) => (
              <button
                key={f.value}
                onClick={() => setOpts((o) => ({ ...o, finish: f.value }))}
                style={{
                  padding: "12px 8px", borderRadius: 2, cursor: "pointer", textAlign: "center",
                  background: opts.finish === f.value ? "var(--accent)" : "var(--panel)",
                  color: opts.finish === f.value ? "#1C1A17" : "var(--ink-dim)",
                  border: "1px solid var(--border)",
                }}
              >
                <div style={{ fontSize: 13, fontWeight: 600 }}>{f.label}</div>
                <div style={{ fontSize: 10, opacity: 0.75, marginTop: 2 }}>{f.hint}</div>
              </button>
            ))}
          </div>

          <div style={{ marginTop: 12, display: "flex", gap: 8, alignItems: "center", flexWrap: "wrap", minHeight: 40 }}>
            {opts.finish === "foil" && FOILS.map((f) => (
              <Swatch key={f.value} active={opts.foil === f.value} background={f.swatch} title={f.label}
                onClick={() => setOpts((o) => ({ ...o, foil: f.value }))} />
            ))}
            {opts.finish === "silkscreen" && INKS.map((i) => (
              <Swatch key={i.value} active={opts.ink === i.value} background={i.swatch} title={i.label}
                onClick={() => setOpts((o) => ({ ...o, ink: i.value }))} />
            ))}
            {opts.finish === "sticker" && SUBSTRATES.map((s) => (
              <Swatch key={s.value} active={opts.substrate === s.value} background={s.swatch} title={s.label}
                onClick={() => setOpts((o) => ({ ...o, substrate: s.value }))} />
            ))}
            <span style={{ color: "var(--ink-faint)", fontSize: 11 }}>
              {opts.finish === "foil" && FOILS.find((f) => f.value === opts.foil)?.label}
              {opts.finish === "silkscreen" && INKS.find((i) => i.value === opts.ink)?.label}
              {opts.finish === "sticker" && SUBSTRATES.find((s) => s.value === opts.substrate)?.label}
            </span>
          </div>
        </div>

        {/* download */}
        <div>
          <button
            onClick={downloadMockup}
            disabled={!analysis || layers.length === 0}
            style={{
              width: "100%", padding: 14,
              background: analysis && layers.length > 0 ? "var(--accent)" : "var(--panel)",
              color: analysis && layers.length > 0 ? "#1C1A17" : "var(--ink-faint)",
              border: "none", borderRadius: 2, fontSize: 13, fontWeight: 600,
              letterSpacing: "0.06em", cursor: analysis && layers.length > 0 ? "pointer" : "default",
            }}
          >
            Download mockup (PNG)
          </button>
          {downloadError && (
            <p style={{ color: "var(--ink-dim)", fontSize: 11, marginTop: 6 }}>
              This photo&apos;s host doesn&apos;t allow downloads — take a screenshot instead.
            </p>
          )}
          <p style={{ color: "var(--ink-faint)", fontSize: 12, lineHeight: 1.8, marginTop: 10 }}>
            Drag your artwork straight on the bottle · scroll or pinch to resize.
          </p>
        </div>
      </div>

      {/* canvas */}
      <div style={{ display: "flex", justifyContent: "center", padding: "8px 0", position: "sticky", top: 24 }}>
        <canvas
          ref={canvasRef}
          width={IW}
          height={IH}
          onPointerDown={onPointerDown}
          onPointerMove={onPointerMove}
          onPointerUp={onPointerUp}
          onPointerCancel={onPointerUp}
          style={{
            borderRadius: 4, backgroundColor: "#1E1C19",
            width: "100%", maxWidth: 460, height: "auto",
            touchAction: "none", cursor: analysis ? "grab" : "default",
          }}
        />
      </div>
    </div>
  );
}
