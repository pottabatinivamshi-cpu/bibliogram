import { useEffect, useMemo, useState } from "react";
import { Animated, Easing, PanResponder, Platform, StyleSheet, Text, View, useWindowDimensions } from "react-native";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import { StatusBar } from "expo-status-bar";
import { Feather } from "@expo/vector-icons";

import { api, type BookCard } from "@/lib/api";
import { BookCover } from "@/components/BookCover";
import { fonts, serif } from "@/lib/theme";

const COLUMNS = 4;
const PER_COLUMN = 7;
const GAP = 14;
const SCROLL_MS = 60000; // one full drift of a column
const native = Platform.OS !== "web";

// The opening screen: a slowly drifting, tilted wall of the catalog's covers,
// BIBLIOGRAM in Playfair Display, and "Slide to start".
export function Welcome({ onStart }: { onStart: () => void }) {
  const insets = useSafeAreaInsets();
  const { width, height } = useWindowDimensions();
  const [books, setBooks] = useState<BookCard[]>([]);

  // The curated fantasy covers (data/seed/welcome_covers.json); the catalog's own covers if those can't load
  useEffect(() => {
    const fromCatalog = () =>
      api.shelves().then((r) => {
        const seen = new Set<string>();
        return r.shelves.flatMap((s) => s.books).filter((b) => b.coverUrl && !seen.has(b.id) && seen.add(b.id));
      });
    api
      .welcomeCovers()
      .then((list) =>
        list.length
          ? list.map((c) => ({
              id: c.coverUrl,
              title: c.title,
              authors: [c.author],
              genres: [],
              // medium images: a fraction of the size of -L, still sharp at this width, so the wall fills in fast
              coverUrl: c.coverUrl.replace("-L.jpg", "-M.jpg"),
            }))
          : fromCatalog()
      )
      .catch(fromCatalog)
      .then((covers) => setBooks(covers.slice(0, COLUMNS * PER_COLUMN)))
      .catch(() => {}); // the screen still works on a plain dark background
  }, []);

  // The wall is wider than the screen so the tilt leaves no empty corners
  const wallWidth = Math.min(width, 520) * 1.6;
  const coverWidth = (wallWidth - GAP * (COLUMNS + 1)) / COLUMNS;
  const columns = useMemo(
    () => Array.from({ length: COLUMNS }, (_, c) => books.filter((_, i) => i % COLUMNS === c)),
    [books]
  );

  return (
    <View style={styles.screen}>
      <StatusBar style="light" />
      <View style={[styles.wall, { width: wallWidth, height: height * 1.5 }]} pointerEvents="none">
        {columns.map((col, c) => (
          <DriftingColumn key={c} books={col} coverWidth={coverWidth} reverse={c % 2 === 1} offset={c * 60} />
        ))}
      </View>

      {/* Lit like the reference: the covers keep their own colours, and only the middle (behind the title),
          the bottom (behind the slider), the top and the edges are darkened */}
      <View style={styles.shade} pointerEvents="none" />
      <View style={styles.light} pointerEvents="none" />
      {Platform.OS === "web" ? null : (
        <>
          <Fade style={{ top: "34%", height: "32%" }} peak={0.6} />
          <Fade style={{ bottom: 0, height: "34%" }} peak={0.85} rising />
        </>
      )}

      <View style={[styles.center, { paddingTop: insets.top }]} pointerEvents="none">
        {/* sized from the screen width: adjustsFontSizeToFit does nothing on the web */}
        <Text
          style={[styles.brand, { fontSize: Math.min(60, (width - 56) / (native ? 10.4 : 7.6)) }]}
          numberOfLines={1}
          adjustsFontSizeToFit
          minimumFontScale={0.6}
        >
          BIBLIOGRAM
        </Text>
        <Text style={styles.tagline}>Born into one world. Free to live in many.</Text>
      </View>

      <View style={[styles.bottom, { paddingBottom: insets.bottom + 48 }]}>
        <SlideToStart onDone={onStart} width={Math.min(width - 64, 320)} />
      </View>
    </View>
  );
}

// A soft dark band for phones (no gradient library needed): thin strips whose darkness eases in and out.
// `rising` fades from clear at the top to dark at the bottom; otherwise it is darkest in the middle.
function Fade({ style, peak, rising }: { style: object; peak: number; rising?: boolean }) {
  const STEPS = 14;
  return (
    <View style={[{ position: "absolute", left: 0, right: 0 }, style]} pointerEvents="none">
      {Array.from({ length: STEPS }, (_, i) => {
        const t = (i + 0.5) / STEPS;
        const level = rising ? t : 1 - Math.abs(t - 0.5) * 2;
        return <View key={i} style={{ flex: 1, backgroundColor: `rgba(0,0,0,${(peak * level * level * (3 - 2 * level)).toFixed(3)})` }} />;
      })}
    </View>
  );
}

// A column of covers moving up (or down) forever: the list is drawn twice, and when
// the first copy has scrolled out of sight the animation starts over from the top.
function DriftingColumn({ books, coverWidth, reverse, offset }: { books: BookCard[]; coverWidth: number; reverse: boolean; offset: number }) {
  const [y] = useState(() => new Animated.Value(0));
  const span = books.length * (coverWidth * 1.5 + GAP);

  useEffect(() => {
    if (!span) return;
    y.setValue(0);
    const loop = Animated.loop(
      Animated.timing(y, { toValue: 1, duration: SCROLL_MS, easing: Easing.linear, useNativeDriver: native })
    );
    loop.start();
    return () => loop.stop();
  }, [y, span]);

  const translateY = y.interpolate({
    inputRange: [0, 1],
    outputRange: reverse ? [-span - offset, -offset] : [-offset, -span - offset],
  });

  return (
    <Animated.View style={[styles.column, { width: coverWidth, transform: [{ translateY }] }]}>
      {[...books, ...books].map((b, i) => (
        // near-black while loading: the usual light grey would look like a blank book on this dark wall
        <BookCover
          key={`${b.id}-${i}`}
          title={b.title}
          author={b.authors[0]}
          coverUrl={b.coverUrl}
          width={coverWidth}
          style={styles.loading}
        />
      ))}
    </Animated.View>
  );
}

const KNOB = 52;
const PAD = 5;

// Drag the round knob to the end to start; let go early and it springs back
function SlideToStart({ onDone, width }: { onDone: () => void; width: number }) {
  const [x] = useState(() => new Animated.Value(0));
  const max = width - KNOB - PAD * 2;

  const responder = useMemo(
    () =>
      PanResponder.create({
        onStartShouldSetPanResponder: () => true,
        onMoveShouldSetPanResponder: () => true,
        onPanResponderMove: (_, g) => x.setValue(Math.max(0, Math.min(max, g.dx))),
        onPanResponderRelease: (_, g) => {
          if (g.dx > max * 0.7) {
            Animated.timing(x, { toValue: max, duration: 140, useNativeDriver: native }).start(() => onDone());
          } else {
            Animated.spring(x, { toValue: 0, useNativeDriver: native, friction: 6 }).start();
          }
        },
        onPanResponderTerminate: () => Animated.spring(x, { toValue: 0, useNativeDriver: native }).start(),
      }),
    [x, max, onDone]
  );

  // the label fades as the knob moves across it
  const labelOpacity = x.interpolate({ inputRange: [0, max * 0.6], outputRange: [1, 0], extrapolate: "clamp" });

  return (
    <View
      style={[styles.track, { width }]}
      accessible
      accessibilityRole="button"
      accessibilityLabel="Slide to start"
      accessibilityActions={[{ name: "activate" }]}
      onAccessibilityAction={onDone}
    >
      <Animated.Text style={[styles.trackLabel, { opacity: labelOpacity }]}>Slide to start</Animated.Text>
      <Animated.View {...responder.panHandlers} style={[styles.knob, { transform: [{ translateX: x }] }]}>
        <Feather name="chevron-right" size={24} color="#000" />
      </Animated.View>
    </View>
  );
}

const styles = StyleSheet.create({
  screen: { flex: 1, backgroundColor: "#000", overflow: "hidden" },
  wall: {
    position: "absolute",
    alignSelf: "center",
    top: "-25%",
    flexDirection: "row",
    justifyContent: "center",
    gap: GAP,
    transform: [{ rotate: "-12deg" }],
    ...(Platform.OS === "web" ? ({ filter: "saturate(1.15) contrast(1.05)" } as object) : null),
  },
  column: { gap: GAP },
  loading: { backgroundColor: "#141414" },
  shade: { ...StyleSheet.absoluteFill, backgroundColor: "rgba(0,0,0,0.18)" },
  light: {
    ...StyleSheet.absoluteFill,
    ...(Platform.OS === "web"
      ? ({
          backgroundImage: [
            // dark glow behind BIBLIOGRAM
            "radial-gradient(ellipse 90% 20% at 50% 50%, rgba(0,0,0,0.75) 0%, rgba(0,0,0,0.4) 55%, rgba(0,0,0,0) 100%)",
            // fade in from the top, deep fade out at the bottom behind the slider
            "linear-gradient(to bottom, rgba(0,0,0,0.6) 0%, rgba(0,0,0,0) 16%, rgba(0,0,0,0) 60%, rgba(0,0,0,0.75) 82%, rgba(0,0,0,0.95) 100%)",
            // darker edges
            "radial-gradient(ellipse at center, rgba(0,0,0,0) 55%, rgba(0,0,0,0.5) 100%)",
          ].join(", "),
        } as object)
      : null),
  },
  center: { ...StyleSheet.absoluteFill, alignItems: "center", justifyContent: "center", paddingHorizontal: 28 },
  brand: {
    fontFamily: serif.black,
    color: "#FFF",
    letterSpacing: 2,
    textShadowColor: "rgba(0,0,0,0.6)",
    textShadowRadius: 18,
    textShadowOffset: { width: 0, height: 4 },
  },
  tagline: { fontFamily: serif.italic, fontSize: 15, color: "rgba(255,255,255,0.85)", marginTop: 6, textAlign: "center" },
  bottom: { position: "absolute", left: 0, right: 0, bottom: 0, alignItems: "center" },
  track: {
    height: KNOB + PAD * 2,
    borderRadius: (KNOB + PAD * 2) / 2,
    padding: PAD,
    justifyContent: "center",
    backgroundColor: "rgba(28,28,28,0.62)",
    borderWidth: 1,
    borderColor: "rgba(255,255,255,0.14)",
    ...(Platform.OS === "web" ? ({ backdropFilter: "blur(10px)", userSelect: "none" } as object) : null),
  },
  trackLabel: {
    position: "absolute",
    alignSelf: "center",
    fontFamily: fonts.medium,
    fontSize: 14,
    letterSpacing: 0.5,
    color: "rgba(255,255,255,0.72)",
  },
  knob: {
    width: KNOB,
    height: KNOB,
    borderRadius: KNOB / 2,
    backgroundColor: "#FFF",
    alignItems: "center",
    justifyContent: "center",
    shadowColor: "#000",
    shadowOpacity: 0.3,
    shadowRadius: 8,
    shadowOffset: { width: 0, height: 2 },
    ...(Platform.OS === "web" ? ({ cursor: "grab" } as object) : null),
  },
});
