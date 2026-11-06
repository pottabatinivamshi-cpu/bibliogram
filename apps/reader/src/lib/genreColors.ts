// One muted colour pair per genre: `accent` for the glass shelf, `soft` for card backgrounds.
// Everything else in the app stays black and white.
export type GenreColor = { name: string; accent: string; soft: string };

export const GENRE_COLORS: Record<string, GenreColor> = {
  Classic: { name: "Vintage Parchment", accent: "#D8C4A8", soft: "#F3EBDD" },
  Mystery: { name: "Dusty Slate Lavender", accent: "#B8B6C8", soft: "#EAE8F0" },
  History: { name: "Sage & Olive", accent: "#A8B49A", soft: "#E9EDE3" },
  Adventure: { name: "Muted Terracotta", accent: "#D6A58F", soft: "#F4E5DB" },
  Romance: { name: "Dusty Rose", accent: "#D9AAB6", soft: "#F5E6E9" },
  Philosophy: { name: "Muted Olive", accent: "#B9B59A", soft: "#F0EFE3" },
  Horror: { name: "Smoky Mauve", accent: "#B9A5B5", soft: "#EEE6ED" },
  Fantasy: { name: "Misty Lavender", accent: "#B8ADCF", soft: "#EEEAF6" },
  "Science Fiction": { name: "Dusty Blue", accent: "#A8BFCC", soft: "#E5EFF3" },
};

const NEUTRAL: GenreColor = { name: "Neutral", accent: "#D6D6D4", soft: "#F1F1EF" };

// A book's colour comes from its first genre the palette knows
export function genreColor(genres: string | string[] | undefined): GenreColor {
  const list = Array.isArray(genres) ? genres : genres ? [genres] : [];
  for (const g of list) if (GENRE_COLORS[g]) return GENRE_COLORS[g];
  return NEUTRAL;
}

// "#D8C4A8", 0.6 → "rgba(216,196,168,0.6)"
export function withAlpha(hex: string, alpha: number) {
  const n = parseInt(hex.slice(1), 16);
  return `rgba(${(n >> 16) & 255},${(n >> 8) & 255},${n & 255},${alpha})`;
}
