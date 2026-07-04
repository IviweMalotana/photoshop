// Photo sources — where product photos come from. The engine only ever sees
// an HTMLImageElement, so new catalogues are added by implementing this
// interface (see bdpCatalogue.ts) without touching the engine or the Studio.

export interface PhotoItem {
  id: string;
  name: string;
  /** small preview; may equal the full url */
  thumbUrl?: string;
}

export interface PhotoSource {
  id: string;
  label: string;
  /** list items, optionally filtered by a search query */
  list(query: string): Promise<PhotoItem[]>;
  /** resolve an item to a loadable (CORS-enabled if cross-origin) image URL */
  resolve(item: PhotoItem): Promise<string>;
}
