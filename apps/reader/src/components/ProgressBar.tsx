import { useState } from "react";
import { Pressable, StyleSheet, View } from "react-native";

import type { Palette } from "@/lib/theme";

type Props = {
  value: number; // current page index
  max: number; // number of pages
  palette: Palette;
  onSeek: (page: number) => void;
};

// Thin line with a dot — tap anywhere to jump there
export function ProgressBar({ value, max, palette: c, onSeek }: Props) {
  const [width, setWidth] = useState(0);
  const share = max > 1 ? value / (max - 1) : 0;

  return (
    <Pressable
      style={styles.hit}
      onLayout={(e) => setWidth(e.nativeEvent.layout.width)}
      onPress={(e) => {
        // locationX can be missing on web — fall back to offsetX
        const raw = e.nativeEvent.locationX ?? (e.nativeEvent as unknown as { offsetX?: number }).offsetX;
        if (!width || max < 1 || typeof raw !== "number" || !Number.isFinite(raw)) return;
        const x = Math.min(Math.max(raw, 0), width);
        onSeek(Math.round((x / width) * (max - 1)));
      }}
      accessibilityRole="adjustable"
      accessibilityLabel="Reading progress"
    >
      {/* pointerEvents none → tap position is always measured on the full bar */}
      <View pointerEvents="none" style={[styles.track, { backgroundColor: c.border }]}>
        <View style={[styles.fill, { width: `${share * 100}%`, backgroundColor: c.text }]} />
      </View>
      <View
        pointerEvents="none"
        style={[styles.dot, { left: share * width - 8, backgroundColor: c.text, borderColor: c.bg }]}
      />
    </Pressable>
  );
}

const styles = StyleSheet.create({
  hit: { flex: 1, height: 28, justifyContent: "center" },
  track: { height: 3, borderRadius: 2, overflow: "hidden" },
  fill: { height: 3 },
  dot: { position: "absolute", width: 16, height: 16, borderRadius: 8, borderWidth: 2 },
});
