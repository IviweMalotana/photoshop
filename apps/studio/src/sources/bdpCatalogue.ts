import type { PhotoItem, PhotoSource } from "./photoSource";

// Adapter for the Be Different Packaging storefront catalogue. Active only
// when NEXT_PUBLIC_BDP_API_URL is configured; the API must serve product
// images with CORS headers (the live BDP API does).
const API = process.env.NEXT_PUBLIC_BDP_API_URL;

export const bdpCatalogue: PhotoSource | null = API
  ? {
      id: "bdp",
      label: "BDP catalogue",
      async list(query: string) {
        const r = await fetch(`${API}/api/storefront/products?pageSize=100`);
        const d = await r.json();
        const items = (d.items ?? d) as { slug: string; name: string; primaryUrl?: string }[];
        const all = items.map((p) => ({ id: p.slug, name: p.name, thumbUrl: p.primaryUrl }));
        const q = query.trim().toLowerCase();
        return q ? all.filter((i) => i.name.toLowerCase().includes(q)) : all;
      },
      async resolve(item: PhotoItem) {
        if (item.thumbUrl) return item.thumbUrl;
        const r = await fetch(`${API}/api/storefront/products/${item.id}`);
        const d = await r.json();
        const img = (d.images as { url: string; isPrimary: boolean }[])
          ?.find((i) => i.isPrimary) ?? d.images?.[0];
        if (!img?.url) throw new Error("no image");
        return img.url;
      },
    }
  : null;
