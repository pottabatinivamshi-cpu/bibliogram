import { Platform } from "react-native";

// Black & white only — two tones the reader can switch between.
export const tones = {
  light: {
    bg: "#FFFFFF",
    surface: "#F4F4F4",
    text: "#000000",
    muted: "#6B6B6B",
    border: "#E2E2E2",
    inverseBg: "#000000",
    inverseText: "#FFFFFF",
  },
  dark: {
    bg: "#000000",
    surface: "#141414",
    text: "#FFFFFF",
    muted: "#9A9A9A",
    border: "#2A2A2A",
    inverseBg: "#FFFFFF",
    inverseText: "#000000",
  },
};

export type Tone = keyof typeof tones;
export type Palette = (typeof tones)[Tone];

export const fonts = {
  regular: "Poppins_400Regular",
  medium: "Poppins_500Medium",
  semibold: "Poppins_600SemiBold",
  bold: "Poppins_700Bold",
  extrabold: "Poppins_800ExtraBold",
};

// Book titles, headings and summaries
export const serif = {
  regular: "PlayfairDisplay_400Regular",
  italic: "PlayfairDisplay_400Regular_Italic",
  semibold: "PlayfairDisplay_600SemiBold",
  bold: "PlayfairDisplay_700Bold",
  black: "PlayfairDisplay_900Black",
};

// Text inputs on the web: hide the browser's coloured focus ring
export const noOutline = Platform.OS === "web" ? ({ outlineStyle: "none" } as object) : {};

// The home page's soft off-white, as in the shelf design
export const page = "#F3F3F1";
