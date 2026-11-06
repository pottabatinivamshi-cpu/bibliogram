import { useEffect, useState } from "react";
import {
  ActivityIndicator,
  Platform,
  Pressable,
  ScrollView,
  StyleSheet,
  Switch,
  Text,
  View,
} from "react-native";
import { router, useLocalSearchParams } from "expo-router";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import { Image } from "expo-image";
import { Feather } from "@expo/vector-icons";

import { api, type BookDetails, type SimilarBook, type SummaryType } from "@/lib/api";
import { BookCover } from "@/components/BookCover";
import { LikeButton } from "@/components/LikeButton";
import { SUMMARY_TYPES } from "@/lib/summaryTypes";
import { markOpened } from "@/lib/history";
import { genreColor } from "@/lib/genreColors";
import { fonts, serif } from "@/lib/theme";

const LANGUAGE_NAMES: Record<string, string> = { en: "English", fr: "French", de: "German", es: "Spanish" };

function compact(n: number) {
  return n >= 1000 ? `${Math.round(n / 1000)}k` : String(n);
}

export default function BookDetailsScreen() {
  const { id } = useLocalSearchParams<{ id: string }>();
  const insets = useSafeAreaInsets();

  // Kept with the id they were loaded for, so a "More like this" tap never shows the previous book
  const [loaded, setLoaded] = useState<BookDetails | null>(null);
  const [similarFor, setSimilarFor] = useState<{ id: string; list: SimilarBook[] } | null>(null);
  const book = loaded?.id === id ? loaded : null;
  const similar = similarFor?.id === id ? similarFor.list : [];
  const [error, setError] = useState<string | null>(null);
  const [type, setType] = useState<SummaryType>("gist");
  const [spoilerFree, setSpoilerFree] = useState(false);
  const [upTo, setUpTo] = useState(3);
  const [opening, setOpening] = useState(false);
  const [openError, setOpenError] = useState<string | null>(null);
  const [expanded, setExpanded] = useState(false);

  useEffect(() => {
    let alive = true;
    api
      .book(id)
      .then((b) => alive && setLoaded(b))
      .catch((e) => alive && setError(e instanceof Error ? e.message : String(e)));
    api
      .similar(id, 8)
      .then((list) => alive && setSimilarFor({ id, list }))
      .catch(() => {}); // "More like this" is optional
    markOpened(id);
    return () => {
      alive = false;
    };
  }, [id]);

  const back = () => (router.canGoBack() ? router.back() : router.replace("/"));

  const read = async () => {
    setOpening(true);
    setOpenError(null);
    try {
      const { readerId } = await api.prepareReader(id);
      router.push({ pathname: "/read/[id]", params: { id: readerId, bookId: id } });
    } catch (e) {
      setOpenError(e instanceof Error ? e.message : String(e));
    } finally {
      setOpening(false);
    }
  };

  const summarize = () =>
    router.push({
      pathname: "/summary/[id]",
      params: { id, type, ...(spoilerFree ? { upTo: String(upTo) } : {}) },
    });

  if (error) {
    return (
      <View style={[styles.center, { paddingTop: insets.top }]}>
        <Text style={styles.errorText}>{error}</Text>
        <Pressable style={styles.secondary} onPress={back}>
          <Text style={styles.secondaryText}>Back</Text>
        </Pressable>
      </View>
    );
  }
  if (!book) {
    return (
      <View style={styles.center}>
        <ActivityIndicator color="#000" />
      </View>
    );
  }

  const author = book.authors.join(", ");
  const chapters = book.chapterCount ?? 0;
  const synopsis = book.description || book.subjects.join(" · ");

  return (
    <View style={styles.screen}>
      <ScrollView contentContainerStyle={{ paddingBottom: insets.bottom + 40 }}>
        {/* ── Cover on top, over a blurred copy of itself ── */}
        <View style={[styles.hero, { paddingTop: insets.top + 56 }]}>
          {/* Blurred copy of the cover, enlarged so the soft blur edges fall outside the frame */}
          {book.coverUrl ? (
            <Image source={book.coverUrl} style={styles.heroBlur} contentFit="cover" blurRadius={40} />
          ) : null}
          <View style={[StyleSheet.absoluteFill, book.coverUrl ? styles.heroShade : styles.heroPlain]} />
          <BookCover title={book.title} author={author} coverUrl={book.coverUrl} width={150} />
          <Pressable
            onPress={back}
            style={[styles.backButton, { top: insets.top + 12 }]}
            hitSlop={8}
            accessibilityLabel="Back"
          >
            <Feather name="chevron-left" size={22} color="#000" />
          </Pressable>
          <View style={[styles.likeSpot, { top: insets.top + 12 }]}>
            <LikeButton bookId={id} />
          </View>
        </View>

        <View style={styles.body}>
          <Text style={styles.title}>{book.title}</Text>
          <Text style={styles.author}>{author}</Text>

          <View style={styles.stats}>
            <Stat icon="bookmark" label="Chapters" value={chapters ? String(chapters) : "—"} />
            <Stat icon="align-left" label="Words" value={book.wordCount ? compact(book.wordCount) : "—"} />
            <Stat icon="globe" label="Language" value={LANGUAGE_NAMES[book.language] ?? book.language.toUpperCase()} />
          </View>

          <View style={styles.genres}>
            {book.genres.map((g) => (
              <Text key={g} style={[styles.chip, { backgroundColor: genreColor(g).soft, borderColor: genreColor(g).accent }]}>
                {g}
              </Text>
            ))}
            {book.publicationYear ? <Text style={styles.chip}>{book.publicationYear}</Text> : null}
          </View>

          {/* ── Read ── */}
          <Pressable
            onPress={read}
            disabled={opening || !book.textReady}
            style={({ pressed }) => [styles.primary, (pressed || opening) && { opacity: 0.8 }]}
          >
            {opening ? <ActivityIndicator color="#FFF" /> : <Feather name="book-open" size={18} color="#FFF" />}
            <Text style={styles.primaryText}>{opening ? "Preparing the book…" : "Read book"}</Text>
          </Pressable>
          {opening ? <Text style={styles.note}>The first time takes about 20 seconds.</Text> : null}
          {openError ? <Text style={styles.errorNote}>{openError}</Text> : null}

          {/* ── Summary ── */}
          <View style={styles.card}>
            <View style={styles.cardHeader}>
              <Feather name="zap" size={16} color="#000" />
              <Text style={styles.cardTitle}>Generate a summary</Text>
            </View>
            <View style={styles.types}>
              {SUMMARY_TYPES.map((t) => {
                const active = t.type === type;
                return (
                  <Pressable
                    key={t.type}
                    onPress={() => setType(t.type)}
                    style={[styles.type, active && styles.typeActive]}
                    accessibilityState={{ selected: active }}
                  >
                    <Feather name={t.icon} size={16} color={active ? "#FFF" : "#000"} />
                    <Text style={[styles.typeLabel, active && { color: "#FFF" }]}>{t.label}</Text>
                    <Text style={[styles.typeHint, active && { color: "#CFCFCF" }]} numberOfLines={1}>
                      {t.hint}
                    </Text>
                  </Pressable>
                );
              })}
            </View>

            {chapters > 1 ? (
              <View style={styles.spoiler}>
                <View style={{ flex: 1 }}>
                  <Text style={styles.spoilerTitle}>Spoiler-free</Text>
                  <Text style={styles.spoilerHint}>
                    {spoilerFree ? `Only reads chapters 1–${upTo}` : "Summarise the whole book"}
                  </Text>
                </View>
                {spoilerFree ? (
                  <View style={styles.stepper}>
                    <Pressable onPress={() => setUpTo((n) => Math.max(1, n - 1))} hitSlop={6} accessibilityLabel="Fewer chapters">
                      <Feather name="minus" size={16} color="#000" />
                    </Pressable>
                    <Text style={styles.stepperValue}>{upTo}</Text>
                    <Pressable onPress={() => setUpTo((n) => Math.min(chapters, n + 1))} hitSlop={6} accessibilityLabel="More chapters">
                      <Feather name="plus" size={16} color="#000" />
                    </Pressable>
                  </View>
                ) : null}
                <Switch
                  value={spoilerFree}
                  onValueChange={setSpoilerFree}
                  trackColor={{ false: "#D6D6D6", true: "#000" }}
                  thumbColor="#FFF"
                  {...(Platform.OS === "web" ? ({ activeThumbColor: "#FFF" } as object) : null)}
                />
              </View>
            ) : null}

            <Pressable
              onPress={summarize}
              disabled={!book.textReady}
              style={({ pressed }) => [styles.secondary, pressed && { opacity: 0.7 }]}
            >
              <Feather name="zap" size={16} color="#000" />
              <Text style={styles.secondaryText}>Generate summary</Text>
            </Pressable>
          </View>

          {/* ── Synopsis ── */}
          {synopsis ? (
            <View style={styles.section}>
              <Text style={styles.sectionTitle}>Synopsis</Text>
              <Text style={styles.synopsis} numberOfLines={expanded ? undefined : 5}>
                {synopsis}
              </Text>
              {synopsis.length > 280 ? (
                <Pressable onPress={() => setExpanded((e) => !e)} hitSlop={6}>
                  <Text style={styles.more}>{expanded ? "Show less" : "Read more"}</Text>
                </Pressable>
              ) : null}
            </View>
          ) : null}

          {/* ── More like this ── */}
          {similar.length ? (
            <View style={styles.section}>
              <Text style={styles.sectionTitle}>More like this</Text>
              <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={styles.similarRow}>
                {similar.map((s) => (
                  <Pressable
                    key={s.id}
                    onPress={() => router.push({ pathname: "/book/[id]", params: { id: s.id } })}
                    style={styles.similarItem}
                  >
                    <BookCover title={s.title} author={s.authors[0]} coverUrl={s.coverUrl} width={88} />
                    <Text style={styles.similarTitle} numberOfLines={2}>
                      {s.title}
                    </Text>
                  </Pressable>
                ))}
              </ScrollView>
            </View>
          ) : null}
        </View>
      </ScrollView>
    </View>
  );
}

function Stat({ icon, label, value }: { icon: keyof typeof Feather.glyphMap; label: string; value: string }) {
  return (
    <View style={styles.stat}>
      <Text style={styles.statLabel}>{label}</Text>
      <View style={styles.statRow}>
        <Feather name={icon} size={13} color="#000" />
        <Text style={styles.statValue}>{value}</Text>
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  screen: { flex: 1, backgroundColor: "#FFF" },
  center: { flex: 1, alignItems: "center", justifyContent: "center", gap: 16, padding: 24, backgroundColor: "#FFF" },
  hero: {
    alignItems: "center",
    paddingBottom: 32,
    overflow: "hidden",
    borderBottomLeftRadius: 28,
    borderBottomRightRadius: 28,
    backgroundColor: "#111",
  },
  likeSpot: { position: "absolute", right: 16 },
  heroBlur: { position: "absolute", top: "-25%", left: "-25%", width: "150%", height: "150%" },
  heroShade: { backgroundColor: "rgba(0,0,0,0.22)" },
  heroPlain: { backgroundColor: "#111" },
  backButton: {
    position: "absolute",
    left: 16,
    width: 40,
    height: 40,
    borderRadius: 20,
    backgroundColor: "#FFF",
    alignItems: "center",
    justifyContent: "center",
    shadowColor: "#000",
    shadowOpacity: 0.12,
    shadowRadius: 6,
    shadowOffset: { width: 0, height: 2 },
  },
  body: { paddingHorizontal: 20, maxWidth: 640, width: "100%", alignSelf: "center" },
  title: { fontFamily: serif.bold, fontSize: 26, lineHeight: 32, color: "#000", textAlign: "center", marginTop: 16 },
  author: { fontFamily: fonts.regular, fontSize: 14, color: "#6B6B6B", textAlign: "center", marginTop: 4 },
  stats: {
    flexDirection: "row",
    marginTop: 20,
    borderWidth: 1,
    borderColor: "#E6E6E6",
    borderRadius: 14,
    paddingVertical: 12,
  },
  stat: { flex: 1, alignItems: "center", gap: 4 },
  statLabel: { fontFamily: fonts.regular, fontSize: 11, color: "#8A8A8A" },
  statRow: { flexDirection: "row", alignItems: "center", gap: 5 },
  statValue: { fontFamily: fonts.semibold, fontSize: 14, color: "#000" },
  genres: { flexDirection: "row", flexWrap: "wrap", justifyContent: "center", gap: 8, marginTop: 14 },
  chip: {
    fontFamily: fonts.medium,
    fontSize: 12,
    color: "#000",
    borderWidth: 1,
    borderColor: "#000",
    borderRadius: 999,
    paddingHorizontal: 12,
    paddingVertical: 3,
    overflow: "hidden",
  },
  primary: {
    marginTop: 22,
    height: 52,
    borderRadius: 14,
    backgroundColor: "#000",
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "center",
    gap: 10,
  },
  primaryText: { fontFamily: fonts.semibold, fontSize: 15, color: "#FFF" },
  note: { fontFamily: fonts.regular, fontSize: 12, color: "#8A8A8A", textAlign: "center", marginTop: 8 },
  errorNote: { fontFamily: fonts.regular, fontSize: 12, color: "#000", textAlign: "center", marginTop: 8 },
  card: { marginTop: 16, borderWidth: 1, borderColor: "#E6E6E6", borderRadius: 16, padding: 14, gap: 12 },
  cardHeader: { flexDirection: "row", alignItems: "center", gap: 8 },
  cardTitle: { fontFamily: serif.bold, fontSize: 17, color: "#000" },
  types: { flexDirection: "row", flexWrap: "wrap", gap: 8 },
  type: {
    flexBasis: "47%",
    flexGrow: 1,
    borderWidth: 1,
    borderColor: "#E0E0E0",
    borderRadius: 12,
    padding: 10,
    gap: 3,
  },
  typeActive: { backgroundColor: "#000", borderColor: "#000" },
  typeLabel: { fontFamily: fonts.semibold, fontSize: 13, color: "#000", marginTop: 2 },
  typeHint: { fontFamily: fonts.regular, fontSize: 11, color: "#8A8A8A" },
  spoiler: { flexDirection: "row", alignItems: "center", gap: 12 },
  spoilerTitle: { fontFamily: fonts.semibold, fontSize: 13, color: "#000" },
  spoilerHint: { fontFamily: fonts.regular, fontSize: 11, color: "#8A8A8A" },
  stepper: {
    flexDirection: "row",
    alignItems: "center",
    gap: 10,
    borderWidth: 1,
    borderColor: "#E0E0E0",
    borderRadius: 999,
    paddingHorizontal: 10,
    paddingVertical: 4,
  },
  stepperValue: { fontFamily: fonts.semibold, fontSize: 13, color: "#000", minWidth: 18, textAlign: "center" },
  secondary: {
    height: 46,
    borderRadius: 12,
    borderWidth: 1.5,
    borderColor: "#000",
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "center",
    gap: 8,
    paddingHorizontal: 18,
  },
  secondaryText: { fontFamily: fonts.semibold, fontSize: 14, color: "#000" },
  section: { marginTop: 26 },
  sectionTitle: { fontFamily: serif.bold, fontSize: 19, color: "#000", marginBottom: 10 },
  synopsis: { fontFamily: fonts.regular, fontSize: 14, lineHeight: 22, color: "#3A3A3A" },
  more: { fontFamily: fonts.semibold, fontSize: 13, color: "#000", marginTop: 6, textDecorationLine: "underline" },
  similarRow: { gap: 14, paddingBottom: 6 },
  similarItem: { width: 88 },
  similarTitle: { fontFamily: serif.bold, fontSize: 12, lineHeight: 15, color: "#000", marginTop: 8 },
  errorText: { fontFamily: fonts.regular, fontSize: 14, color: "#000", textAlign: "center" },
});
