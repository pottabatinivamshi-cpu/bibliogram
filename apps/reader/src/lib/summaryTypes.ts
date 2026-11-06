import type { Feather } from "@expo/vector-icons";
import type { SummaryType } from "@/lib/api";

// The four summary types the summary model produces (booksum: gist / blurb / chapter / page)
export const SUMMARY_TYPES: {
  type: SummaryType;
  label: string;
  tab: string;
  hint: string;
  icon: keyof typeof Feather.glyphMap;
}[] = [
  { type: "gist", label: "Gist", tab: "Gist", hint: "Overview, plot, characters", icon: "file-text" },
  { type: "blurb", label: "Blurb", tab: "Blurb", hint: "Back-cover, spoiler-free", icon: "book-open" },
  { type: "chapter", label: "Chapter-wise", tab: "Chapters", hint: "Every chapter in brief", icon: "list" },
  { type: "page", label: "Page-by-page", tab: "Pages", hint: "Each section in a line", icon: "layers" },
];
