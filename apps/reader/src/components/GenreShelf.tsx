import { useRef } from "react";
import { Platform, Pressable, ScrollView, StyleSheet, Text, View } from "react-native";
import { router } from "expo-router";
import { Feather } from "@expo/vector-icons";

import type { ScrollViewInstance } from "react-native";

import type { Shelf } from "@/lib/api";
import { BookCover } from "@/components/BookCover";
import { genreColor, withAlpha } from "@/lib/genreColors";
import { fonts, serif } from "@/lib/theme";

const COVER_W = 104;
const COVER_H = COVER_W * 1.5;
const GAP = 16;
const SIDE = 24;
// The glass shelf covers the lower part of the books and sticks out a little below them
const SHELF_TOP = COVER_H * 0.6;
const SHELF_H = COVER_H * 0.4 + 14;

// One genre: heading, arrows, and a row of covers standing on a frosted-glass shelf
export function GenreShelf({ shelf }: { shelf: Shelf }) {
  const scroll = useRef<ScrollViewInstance>(null);
  const color = genreColor(shelf.genre);
  const x = useRef(0);

  const step = (dir: 1 | -1) => {
    x.current = Math.max(0, x.current + dir * (COVER_W + GAP) * 2);
    scroll.current?.scrollTo({ x: x.current, animated: true });
  };

  return (
    <View style={styles.section}>
      <View style={styles.header}>
        <Text style={styles.genre}>{shelf.genre}</Text>
        <View style={styles.right}>
          <Text style={styles.count}>
            {shelf.count} {shelf.count === 1 ? "book" : "books"}
          </Text>
          <Pressable onPress={() => step(-1)} hitSlop={8} accessibilityLabel={`Scroll ${shelf.genre} left`}>
            <Feather name="chevron-left" size={18} color="#8A8A8A" />
          </Pressable>
          <Pressable onPress={() => step(1)} hitSlop={8} accessibilityLabel={`Scroll ${shelf.genre} right`}>
            <Feather name="chevron-right" size={18} color="#8A8A8A" />
          </Pressable>
        </View>
      </View>

      <View>
        <ScrollView
          ref={scroll}
          horizontal
          showsHorizontalScrollIndicator={false}
          onScroll={(e) => (x.current = e.nativeEvent.contentOffset.x)}
          scrollEventThrottle={32}
          contentContainerStyle={styles.row}
        >
          {shelf.books.map((b) => (
            <Pressable
              key={b.id}
              onPress={() => router.push({ pathname: "/book/[id]", params: { id: b.id } })}
              style={({ pressed }) => [styles.item, pressed && { opacity: 0.75 }]}
              accessibilityLabel={`${b.title} by ${b.authors.join(", ")}`}
            >
              <BookCover title={b.title} author={b.authors[0]} coverUrl={b.coverUrl} width={COVER_W} />
              <Text style={styles.title} numberOfLines={2}>
                {b.title}
              </Text>
            </Pressable>
          ))}
        </ScrollView>

        {/* Tinted acrylic in the genre's colour */}
        <View
          pointerEvents="none"
          style={[styles.shelf, { backgroundColor: withAlpha(color.accent, 0.62), borderColor: withAlpha(color.soft, 0.9) }]}
        >
          <View style={styles.shelfHighlight} />
          <View style={[styles.screw, { left: 10 }]} />
          <View style={[styles.screw, { right: 10 }]} />
        </View>
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  section: { marginBottom: 28 },
  header: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
    paddingHorizontal: SIDE,
    marginBottom: 14,
  },
  genre: { fontFamily: fonts.medium, fontSize: 16, color: "#111" },
  right: { flexDirection: "row", alignItems: "center", gap: 10 },
  count: { fontFamily: fonts.regular, fontSize: 12, color: "#9A9A9A", marginRight: 2 },
  row: { paddingHorizontal: SIDE, gap: GAP, paddingTop: 2, paddingBottom: 6 },
  item: { width: COVER_W },
  title: {
    fontFamily: serif.bold,
    fontSize: 13,
    lineHeight: 17,
    color: "#000",
    marginTop: SHELF_TOP + SHELF_H - COVER_H + 10,
  },
  shelf: {
    position: "absolute",
    left: SIDE - 8,
    right: SIDE - 8,
    top: 2 + SHELF_TOP,
    height: SHELF_H,
    borderRadius: 4,
    borderWidth: 1,
    shadowColor: "#000",
    shadowOpacity: 0.12,
    shadowRadius: 8,
    shadowOffset: { width: 0, height: 4 },
    ...(Platform.OS === "web" ? ({ backdropFilter: "blur(2.5px)" } as object) : null),
  },
  shelfHighlight: { position: "absolute", left: 0, right: 0, top: 0, height: 1, backgroundColor: "rgba(255,255,255,0.7)" },
  screw: {
    position: "absolute",
    top: SHELF_H / 2 - 4,
    width: 8,
    height: 8,
    borderRadius: 4,
    backgroundColor: "rgba(255,255,255,0.85)",
    borderWidth: 1,
    borderColor: "rgba(0,0,0,0.25)",
  },
});
