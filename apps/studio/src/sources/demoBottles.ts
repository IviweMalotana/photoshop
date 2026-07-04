import type { PhotoItem, PhotoSource } from "./photoSource";

// Bundled sample bottles (same-origin, in /public/demo) so the studio is
// usable instantly, before anyone uploads a photo.
const ITEMS: PhotoItem[] = [
  { id: "amber", name: "Amber glass bottle", thumbUrl: "/demo/bottle-amber.png" },
  { id: "green", name: "Green glass tall bottle", thumbUrl: "/demo/bottle-green.png" },
  { id: "white", name: "White cosmetic bottle", thumbUrl: "/demo/bottle-white.png" },
];

export const demoBottles: PhotoSource = {
  id: "demo",
  label: "Sample bottles",
  async list(query: string) {
    const q = query.trim().toLowerCase();
    return q ? ITEMS.filter((i) => i.name.toLowerCase().includes(q)) : ITEMS;
  },
  async resolve(item: PhotoItem) {
    return item.thumbUrl!;
  },
};
