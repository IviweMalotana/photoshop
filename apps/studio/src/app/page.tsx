import Studio from "@/components/Studio";

export default function Home() {
  return (
    <main style={{ maxWidth: 1120, margin: "0 auto", padding: "48px 20px 80px" }}>
      <header style={{ marginBottom: 40 }}>
        <p style={{
          color: "var(--accent)", fontSize: 11, textTransform: "uppercase",
          letterSpacing: "0.2em", margin: "0 0 12px",
        }}>
          Bottle Mockup Studio
        </p>
        <h1 style={{
          fontFamily: "var(--font-display)", fontWeight: 300, fontSize: 52,
          lineHeight: 1.05, margin: "0 0 16px",
        }}>
          your design, on the real bottle.
        </h1>
        <p style={{ color: "var(--ink-dim)", fontSize: 15, lineHeight: 1.8, maxWidth: 560, margin: 0 }}>
          Pick a sample bottle or upload your own product photo, drop in a logo,
          label or text, and see it wrapped onto the bottle&apos;s true shape and lit
          by the photo&apos;s own reflections — as silk-screen ink, hot-stamp foil or
          a printed sticker. Everything renders in your browser.
        </p>
      </header>
      <Studio />
      <footer style={{ marginTop: 56, color: "var(--ink-faint)", fontSize: 12, lineHeight: 1.8 }}>
        Renders are physically grounded previews, not print proofs. Product photos
        work best on a plain background with the bottle upright and fully in frame.
      </footer>
    </main>
  );
}
