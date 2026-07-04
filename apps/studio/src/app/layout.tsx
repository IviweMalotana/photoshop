import type { Metadata } from "next";
import "./globals.css";

export const metadata: Metadata = {
  title: "Bottle Mockup Studio",
  description:
    "Photoreal packaging mockups in your browser — wrap your logo, label or text onto real product photos with silkscreen, hot-stamp foil and sticker finishes.",
};

export default function RootLayout({ children }: { children: React.ReactNode }) {
  return (
    <html lang="en">
      <body>{children}</body>
    </html>
  );
}
