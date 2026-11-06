import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import {
  ActivityIndicator,
  FlatList,
  Platform,
  Pressable,
  ScrollView,
  StyleSheet,
  Text,
  View,
} from "react-native";
import { router, useLocalSearchParams } from "expo-router";
import { StatusBar } from "expo-status-bar";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import { Feather } from "@expo/vector-icons";

import type { ScrollViewInstance } from "react-native";
import { api, type Chapter, type Language, type Page, type Toc } from "@/lib/api";
import { fonts, tones, type Tone } from "@/lib/theme";
import { load, save } from "@/lib/storage";
import { Sheet, SheetLabel } from "@/components/Sheet";
import { ProgressBar } from "@/components/ProgressBar";
import { TranslateMenu } from "@/components/TranslateMenu";
import { useReadingTracker } from "@/lib/useReadingTracker";

// ~1000 characters per chunk → 2 chunks ≈ one phone screen
const CHUNKS_PER_PAGE = 2;

// Justify only Latin scripts — Indic / Arabic scripts get large word gaps
const JUSTIFY_LANGS = new Set(["en", "fr", "es", "de", "it", "pt"]);

const FONT_SIZES = [14, 16, 17, 19, 21, 24];
const MARGINS = { narrow: 14, normal: 24, wide: 40 } as const;
type Margin = keyof typeof MARGINS;

type Settings = { tone: Tone; fontSize: number; margin: Margin; lang: string };
const DEFAULT_SETTINGS: Settings = { tone: "light", fontSize: 17, margin: "normal", lang: "hi" };

type ReaderPage = { from: number; count: number; chapter: Chapter; startsChapter: boolean };

// Pages never cross a chapter boundary, so every chapter
// starts at the top of a page with its heading
function buildPages(toc: Toc): ReaderPage[] {
  const pages: ReaderPage[] = [];
  for (const chapter of toc.chapters) {
    const end = chapter.firstChunk + chapter.chunkCount;
    for (let from = chapter.firstChunk; from < end; from += CHUNKS_PER_PAGE) {
      pages.push({
        from,
        count: Math.min(CHUNKS_PER_PAGE, end - from),
        chapter,
        startsChapter: from === chapter.firstChunk,
      });
    }
  }
  return pages;
}

// "CHAPTER I. Down the Rabbit-Hole" → ["CHAPTER I", "DOWN THE RABBIT-HOLE"]
function splitHeading(title: string | null): [string, string | null] {
  if (!title) return ["", null];
  const m = title.match(/^((?:chapter|book|part|section)\s+[\w]+)\.?\s+(.+)$/i);
  if (m) return [m[1].toUpperCase(), m[2].replace(/\.$/, "").toUpperCase()];
  return [title.replace(/\.$/, "").toUpperCase(), null];
}

export default function Reader() {
  // id = the translation service's book; bookId = the catalog book (for reading progress)
  const { id, bookId } = useLocalSearchParams<{ id: string; bookId?: string }>();
  const insets = useSafeAreaInsets();

  const [toc, setToc] = useState<Toc | null>(null);
  const [languages, setLanguages] = useState<Language[]>([]);
  const [settings, setSettings] = useState<Settings>(DEFAULT_SETTINGS);
  const [pageIdx, setPageIdx] = useState(0);
  const [translate, setTranslate] = useState(false);
  // Last page shown — kept on screen (dimmed) while the next one loads
  const [page, setPage] = useState<Page | null>(null);
  // Which request the latest result belongs to
  const [result, setResult] = useState<{ key: string; error?: string } | null>(null);
  const [tocError, setTocError] = useState<string | null>(null);
  const [sheet, setSheet] = useState<"settings" | "contents" | "language" | null>(null);

  const cache = useRef(new Map<string, Promise<Page>>());
  const scrollRef = useRef<ScrollViewInstance>(null);

  const c = tones[settings.tone];
  const pages = useMemo(() => (toc ? buildPages(toc) : []), [toc]);
  const current = pages[pageIdx];
  const lang = translate ? settings.lang : null;
  const langName = languages.find((l) => l.code === settings.lang)?.name ?? settings.lang.toUpperCase();
  const pageKey = current ? `${current.from}:${lang ?? "orig"}` : null;
  const loading = pageKey !== null && result?.key !== pageKey;
  const error = tocError ?? (result?.key === pageKey ? result?.error ?? null : null);

  // ── Initial load: TOC, languages, saved settings + position ──
  useEffect(() => {
    let alive = true;
    (async () => {
      try {
        const [t, l, s, p] = await Promise.all([
          api.toc(id),
          api.languages().catch(() => ({ languages: [] })),
          load("reader:settings", DEFAULT_SETTINGS),
          load(`reader:progress:${id}`, { page: 0 }),
        ]);
        if (!alive) return;
        setToc(t);
        setLanguages(l.languages.filter((x) => x.code !== t.originalLanguage));
        setSettings(s);
        setPageIdx(Math.min(Number.isFinite(p.page) ? p.page : 0, Math.max(0, buildPages(t).length - 1)));
      } catch (e) {
        if (alive) setTocError(e instanceof Error ? e.message : String(e));
      }
    })();
    return () => {
      alive = false;
    };
  }, [id]);

  // Cached fetch — the same page + language is only requested once
  const fetchPage = useCallback(
    (p: ReaderPage, language: string | null, key: string) => {
      let pending = cache.current.get(key);
      if (!pending) {
        pending = api.page(id, p.from, p.count, language);
        // Failed requests and partly-failed translations are retried next time
        pending.then(
          (p) => p.chunksFailed > 0 && cache.current.delete(key),
          () => cache.current.delete(key)
        );
        cache.current.set(key, pending);
      }
      return pending;
    },
    [id]
  );

  // ── Load the current page (translating it if needed) ──
  useEffect(() => {
    if (!current || !pageKey) return;
    let alive = true;

    fetchPage(current, lang, pageKey)
      .then((data) => {
        if (!alive) return;
        setPage(data);
        setResult({ key: pageKey });
        scrollRef.current?.scrollTo({ y: 0, animated: false });
        // Translate the next page in the background so it's ready
        const next = pages[pageIdx + 1];
        if (next) fetchPage(next, lang, `${next.from}:${lang ?? "orig"}`).catch(() => {});
      })
      .catch((e) => alive && setResult({ key: pageKey, error: e instanceof Error ? e.message : String(e) }));

    save(`reader:progress:${id}`, { page: pageIdx });
    return () => {
      alive = false;
    };
  }, [current, pageKey, lang, fetchPage, pages, pageIdx, id]);

  useReadingTracker(bookId, toc, pages, pageIdx);

  const updateSettings = (patch: Partial<Settings>) => {
    setSettings((s) => {
      const next = { ...s, ...patch };
      save("reader:settings", next);
      return next;
    });
  };

  const goTo = useCallback(
    (i: number) => {
      if (!Number.isFinite(i)) return;
      setPageIdx(Math.min(Math.max(Math.round(i), 0), Math.max(pages.length - 1, 0)));
    },
    [pages.length]
  );

  // Arrow keys turn pages on the web
  useEffect(() => {
    if (Platform.OS !== "web") return;
    const onKey = (e: KeyboardEvent) => {
      if (sheet) return;
      if (e.key === "ArrowRight") goTo(pageIdx + 1);
      if (e.key === "ArrowLeft") goTo(pageIdx - 1);
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [goTo, pageIdx, sheet]);

  const [headingTop, headingBottom] = splitHeading(current?.chapter.chapterTitle ?? null);
  const paragraphs = (page?.chunks ?? []).flatMap((ch) => ch.text.split(/\n{2,}/)).filter((p) => p.trim());
  const showingStale = loading && page !== null;
  const margin = MARGINS[settings.margin];

  return (
    <View style={[styles.screen, { backgroundColor: c.bg, paddingTop: insets.top }]}>
      <StatusBar style={settings.tone === "dark" ? "light" : "dark"} />

      {/* ── Top bar ── */}
      <View style={[styles.topBar, { borderBottomColor: c.border }]}>
        <Pressable
          onPress={() => (router.canGoBack() ? router.back() : router.replace("/"))}
          hitSlop={12}
          accessibilityLabel="Back to library"
        >
          <Feather name="arrow-left" size={24} color={c.text} />
        </Pressable>
        <View style={styles.topActions}>
          <Pressable
            onPress={() => updateSettings({ tone: settings.tone === "light" ? "dark" : "light" })}
            hitSlop={12}
            accessibilityLabel={settings.tone === "light" ? "Switch to dark mode" : "Switch to light mode"}
          >
            <Feather name={settings.tone === "light" ? "moon" : "sun"} size={21} color={c.text} />
          </Pressable>
          <Pressable onPress={() => setSheet("contents")} hitSlop={12} accessibilityLabel="Contents">
            <Feather name="list" size={22} color={c.text} />
          </Pressable>
          <Pressable onPress={() => setSheet("settings")} hitSlop={12} accessibilityLabel="Reading settings">
            <Text style={[styles.aa, { color: c.text }]}>Aa</Text>
          </Pressable>
        </View>
      </View>

      {/* ── Page ── */}
      <View style={styles.flex}>
      <ScrollView
        ref={scrollRef}
        style={styles.flex}
        contentContainerStyle={[styles.pageContent, { paddingHorizontal: margin }]}
      >
        {!toc && !error && <ActivityIndicator color={c.text} style={{ marginTop: 80 }} />}

        {error && (
          <View style={[styles.errorBox, { borderColor: c.text }]}>
            <Text style={[styles.errorTitle, { color: c.text }]}>Something went wrong</Text>
            <Text style={[styles.errorText, { color: c.muted }]}>{error}</Text>
          </View>
        )}

        {current?.startsChapter && headingTop !== "" && (
          <View style={styles.heading}>
            <Text style={[styles.headingTop, { color: c.text }]}>{headingTop}</Text>
            {headingBottom && <Text style={[styles.headingBottom, { color: c.text }]}>{headingBottom}</Text>}
          </View>
        )}

        <View style={{ opacity: showingStale ? 0.25 : 1 }}>
          {paragraphs.map((p, i) => (
            <Text
              key={`${page?.from}-${i}`}
              style={[
                styles.paragraph,
                {
                  color: c.text,
                  textAlign: JUSTIFY_LANGS.has(page?.language ?? "en") ? "justify" : "left",
                  fontSize: settings.fontSize,
                  lineHeight: Math.round(settings.fontSize * 1.75),
                },
              ]}
            >
              {p}
            </Text>
          ))}
        </View>

        {page && page.chunksFailed > 0 && (
          <Text style={[styles.note, { color: c.muted }]}>
            {"Part of this page couldn't be translated — showing the original. Turn the page and come back to retry."}
          </Text>
        )}
      </ScrollView>

      {loading && (
        <View style={styles.loadingBadge} pointerEvents="none">
          <View style={[styles.loadingPill, { backgroundColor: c.inverseBg }]}>
            <ActivityIndicator size="small" color={c.inverseText} />
            <Text style={[styles.loadingText, { color: c.inverseText }]}>
              {lang ? `Translating to ${langName}…` : "Loading…"}
            </Text>
          </View>
        </View>
      )}

      {/* ── Floating translate menu ── */}
      <TranslateMenu
        palette={c}
        translating={translate}
        languageName={langName}
        bottom={16}
        onOriginal={() => setTranslate(false)}
        onTranslate={() => setTranslate(true)}
        onChangeLanguage={() => setSheet("language")}
      />
      </View>

      {/* ── Footer: chapter + progress ── */}
      <View style={[styles.footer, { borderTopColor: c.border, paddingBottom: insets.bottom + 10 }]}>
        <Text style={[styles.footerChapter, { color: c.text }]} numberOfLines={1}>
          {current?.chapter.chapterTitle ?? toc?.title ?? ""}
        </Text>
        <View style={styles.progressRow}>
          <Pressable onPress={() => goTo(pageIdx - 1)} disabled={pageIdx === 0} hitSlop={10} accessibilityLabel="Previous page">
            <Feather name="chevron-left" size={24} color={pageIdx === 0 ? c.border : c.text} />
          </Pressable>
          <ProgressBar value={pageIdx} max={pages.length} palette={c} onSeek={goTo} />
          <Pressable
            onPress={() => goTo(pageIdx + 1)}
            disabled={pageIdx >= pages.length - 1}
            hitSlop={10}
            accessibilityLabel="Next page"
          >
            <Feather name="chevron-right" size={24} color={pageIdx >= pages.length - 1 ? c.border : c.text} />
          </Pressable>
        </View>
        <Text style={[styles.pageCount, { color: c.muted }]}>
          {pages.length ? `${pageIdx + 1} of ${pages.length}` : ""}
        </Text>
      </View>

      {/* ── Reading settings ── */}
      <Sheet visible={sheet === "settings"} title="Reading settings" palette={c} onClose={() => setSheet(null)}>
        <ScrollView>
          <SheetLabel palette={c}>Font size</SheetLabel>
          <View style={styles.sizeRow}>
            <Pressable
              onPress={() => updateSettings({ fontSize: FONT_SIZES[Math.max(0, FONT_SIZES.indexOf(settings.fontSize) - 1)] })}
              style={[styles.sizeBtn, { borderColor: c.text }]}
              accessibilityLabel="Smaller text"
            >
              <Text style={[styles.sizeSmall, { color: c.text }]}>A</Text>
            </Pressable>
            <View style={styles.sizeDots}>
              {FONT_SIZES.map((s) => (
                <View key={s} style={[styles.sizeDot, { backgroundColor: s <= settings.fontSize ? c.text : c.border }]} />
              ))}
            </View>
            <Pressable
              onPress={() =>
                updateSettings({
                  fontSize: FONT_SIZES[Math.min(FONT_SIZES.length - 1, FONT_SIZES.indexOf(settings.fontSize) + 1)],
                })
              }
              style={[styles.sizeBtn, { borderColor: c.text }]}
              accessibilityLabel="Larger text"
            >
              <Text style={[styles.sizeLarge, { color: c.text }]}>A</Text>
            </Pressable>
          </View>

          <SheetLabel palette={c}>Margins</SheetLabel>
          <View style={styles.chips}>
            {(Object.keys(MARGINS) as Margin[]).map((m) => (
              <Chip key={m} label={m[0].toUpperCase() + m.slice(1)} active={settings.margin === m} palette={c} onPress={() => updateSettings({ margin: m })} />
            ))}
          </View>
        </ScrollView>
      </Sheet>

      {/* ── Translation language ── */}
      <Sheet visible={sheet === "language"} title="Translate to" palette={c} onClose={() => setSheet(null)}>
        <ScrollView>
          <View style={[styles.chips, styles.languageChips]}>
            {languages.map((l) => (
              <Chip
                key={l.code}
                label={l.name}
                active={settings.lang === l.code}
                palette={c}
                onPress={() => {
                  updateSettings({ lang: l.code });
                  setTranslate(true);
                  setSheet(null);
                }}
              />
            ))}
          </View>
        </ScrollView>
      </Sheet>

      {/* ── Contents ── */}
      <Sheet visible={sheet === "contents"} title="Contents" palette={c} onClose={() => setSheet(null)}>
        <FlatList
          data={toc?.chapters ?? []}
          keyExtractor={(ch) => String(ch.firstChunk)}
          renderItem={({ item }) => {
            const active = current?.chapter.firstChunk === item.firstChunk;
            return (
              <Pressable
                style={[styles.tocRow, { borderBottomColor: c.border }]}
                onPress={() => {
                  goTo(pages.findIndex((p) => p.from === item.firstChunk));
                  setSheet(null);
                }}
              >
                <Text
                  style={[styles.tocText, { color: c.text, fontFamily: active ? fonts.bold : fonts.regular }]}
                  numberOfLines={2}
                >
                  {item.chapterTitle ?? "Untitled section"}
                </Text>
                {active && <Feather name="bookmark" size={16} color={c.text} />}
              </Pressable>
            );
          }}
        />
      </Sheet>
    </View>
  );
}

function Chip({
  label,
  active,
  palette: c,
  onPress,
}: {
  label: string;
  active: boolean;
  palette: (typeof tones)[Tone];
  onPress: () => void;
}) {
  return (
    <Pressable
      onPress={onPress}
      style={[styles.chip, { borderColor: c.text, backgroundColor: active ? c.inverseBg : "transparent" }]}
      accessibilityRole="button"
      accessibilityState={{ selected: active }}
    >
      <Text style={[styles.chipText, { color: active ? c.inverseText : c.text }]}>{label}</Text>
    </Pressable>
  );
}

const styles = StyleSheet.create({
  flex: { flex: 1 },
  screen: { flex: 1 },
  topBar: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
    paddingHorizontal: 20,
    paddingVertical: 12,
    borderBottomWidth: StyleSheet.hairlineWidth,
  },
  topActions: { flexDirection: "row", alignItems: "center", gap: 22 },
  aa: { fontFamily: fonts.semibold, fontSize: 18 },
  pageContent: { paddingTop: 28, paddingBottom: 32, maxWidth: 720, width: "100%", alignSelf: "center" },
  heading: { alignItems: "center", marginBottom: 24, marginTop: 8 },
  headingTop: { fontFamily: fonts.bold, fontSize: 18, letterSpacing: 1.5, textAlign: "center" },
  headingBottom: { fontFamily: fonts.bold, fontSize: 18, letterSpacing: 1.5, textAlign: "center", marginTop: 2 },
  paragraph: { fontFamily: fonts.regular, marginBottom: 14 },
  note: { fontFamily: fonts.regular, fontSize: 12, marginTop: 8, fontStyle: "italic" },
  errorBox: { borderWidth: 1, borderRadius: 16, padding: 18, gap: 4, marginTop: 24 },
  errorTitle: { fontFamily: fonts.bold, fontSize: 16 },
  errorText: { fontFamily: fonts.regular, fontSize: 13 },
  loadingBadge: { position: "absolute", top: 120, left: 0, right: 0, alignItems: "center" },
  loadingPill: { flexDirection: "row", alignItems: "center", gap: 10, borderRadius: 999, paddingHorizontal: 18, paddingVertical: 10 },
  loadingText: { fontFamily: fonts.semibold, fontSize: 13 },
  footer: {
    borderTopWidth: StyleSheet.hairlineWidth,
    paddingTop: 10,
    paddingHorizontal: 20,
    alignItems: "center",
    width: "100%",
    maxWidth: 720,
    alignSelf: "center",
  },
  footerChapter: { fontFamily: fonts.semibold, fontSize: 13, maxWidth: "90%" },
  progressRow: { flexDirection: "row", alignItems: "center", gap: 12, width: "100%", marginTop: 4 },
  pageCount: { fontFamily: fonts.medium, fontSize: 12, marginTop: 2 },
  chips: { flexDirection: "row", flexWrap: "wrap", gap: 8 },
  languageChips: { marginTop: 12, paddingBottom: 8 },
  chip: { borderWidth: 1, borderRadius: 999, paddingHorizontal: 16, paddingVertical: 8 },
  chipText: { fontFamily: fonts.semibold, fontSize: 13 },
  sizeRow: { flexDirection: "row", alignItems: "center", gap: 14 },
  sizeBtn: { width: 44, height: 44, borderRadius: 22, borderWidth: 1, alignItems: "center", justifyContent: "center" },
  sizeSmall: { fontFamily: fonts.bold, fontSize: 13 },
  sizeLarge: { fontFamily: fonts.bold, fontSize: 21 },
  sizeDots: { flex: 1, flexDirection: "row", justifyContent: "space-between", paddingHorizontal: 6 },
  sizeDot: { width: 10, height: 10, borderRadius: 5 },
  tocRow: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
    gap: 12,
    paddingVertical: 14,
    borderBottomWidth: StyleSheet.hairlineWidth,
  },
  tocText: { flex: 1, fontSize: 15 },
});
