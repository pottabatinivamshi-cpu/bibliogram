import { useEffect, useState } from "react";
import { ActivityIndicator, Animated, Platform, Pressable, ScrollView, StyleSheet, Text, View } from "react-native";
import { router, useLocalSearchParams } from "expo-router";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import { Feather } from "@expo/vector-icons";

import { api, type Summary, type SummarySection, type SummaryType } from "@/lib/api";
import { SUMMARY_TYPES } from "@/lib/summaryTypes";
import { fonts, serif } from "@/lib/theme";

const POLL_MS = 2000;

type State =
  | { status: "loading"; step: "queued" | "running" | "starting" | "polishing" }
  | { status: "done"; summary: Summary }
  | { status: "failed"; error: string };

// "**Count Dracula**" → plain text; the model writes light Markdown inside paragraphs
// The polished summary arrives as Markdown: "## Heading" + paragraphs (the "# Title" header is skipped)
function markdownSections(md: string): SummarySection[] {
  const out: SummarySection[] = [];
  const oneLine = (t: string) => t.replace(/\s*\n\s*/g, " ");
  for (const block of md.split(/\n{2,}/)) {
    const text = block.trim();
    if (!text || /^# /.test(text) || /^\*[^*].*\*$/.test(text)) continue;
    const heading = text.match(/^##+ (.+)$/m);
    if (heading && text.startsWith("#")) {
      const rest = text.slice(heading[0].length).trim();
      out.push({ heading: heading[1].trim(), paragraphs: rest ? [oneLine(rest)] : [] });
    } else {
      if (!out.length) out.push({ heading: "", paragraphs: [] });
      out[out.length - 1].paragraphs.push(oneLine(text));
    }
  }
  return out;
}

const plain = (s: string) => s.replace(/\*\*(.+?)\*\*/g, "$1").replace(/(^|\s)_(.+?)_(?=\s|$)/g, "$1$2");

export default function SummaryScreen() {
  const params = useLocalSearchParams<{ id: string; type?: SummaryType; upTo?: string }>();
  const insets = useSafeAreaInsets();
  const id = params.id;
  const upTo = params.upTo ? Number(params.upTo) : null;

  const [type, setType] = useState<SummaryType>(params.type ?? "gist");
  const [title, setTitle] = useState("");
  const [attempt, setAttempt] = useState(0);
  // The latest state, kept with the request it belongs to: switching tabs shows "starting" until the new one answers
  const request = `${id}|${type}|${upTo}|${attempt}`;
  const [stored, setStored] = useState<{ request: string; state: State } | null>(null);
  const state: State = stored?.request === request ? stored.state : { status: "loading", step: "starting" };
  const [pulse] = useState(() => new Animated.Value(0));

  useEffect(() => {
    api.book(id).then((b) => setTitle(b.title)).catch(() => {});
  }, [id]);

  // Start (or reuse) the job, then poll until it is done
  useEffect(() => {
    let alive = true;
    let timer: ReturnType<typeof setTimeout> | undefined;
    const setState = (next: State) => alive && setStored({ request, state: next });

    const poll = async (jobId: string) => {
      try {
        const job = await api.summaryJob(jobId);
        if (!alive) return;
        if (job.status === "done" && job.result) setState({ status: "done", summary: job.result });
        else if (job.status === "failed") setState({ status: "failed", error: job.error ?? "The summary failed" });
        else {
          setState({ status: "loading", step: job.step === "polishing" ? "polishing" : job.status === "queued" ? "queued" : "running" });
          timer = setTimeout(() => poll(jobId), POLL_MS);
        }
      } catch (e) {
        setState({ status: "failed", error: e instanceof Error ? e.message : String(e) });
      }
    };

    api
      .startSummary(id, type, upTo)
      .then((job) => {
        if (!alive) return;
        if (job.status === "done" && job.result) setState({ status: "done", summary: job.result });
        else if (job.jobId) poll(job.jobId);
        else setState({ status: "failed", error: job.error ?? "Could not start the summary" });
      })
      .catch((e) => setState({ status: "failed", error: e instanceof Error ? e.message : String(e) }));

    return () => {
      alive = false;
      if (timer) clearTimeout(timer);
    };
  }, [id, type, upTo, request]);

  useEffect(() => {
    const loop = Animated.loop(
      Animated.timing(pulse, { toValue: 1, duration: 1400, useNativeDriver: Platform.OS !== "web" })
    );
    loop.start();
    return () => loop.stop();
  }, [pulse]);

  const back = () => (router.canGoBack() ? router.back() : router.replace({ pathname: "/book/[id]", params: { id } }));
  const label = SUMMARY_TYPES.find((t) => t.type === type)?.label ?? type;

  return (
    <View style={styles.screen}>
      <View style={[styles.top, { paddingTop: insets.top + 8 }]}>
        {state.status === "loading" ? (
          <View style={styles.progressTrack}>
            <Animated.View
              style={[
                styles.progressBar,
                { transform: [{ translateX: pulse.interpolate({ inputRange: [0, 1], outputRange: [-120, 360] }) }] },
              ]}
            />
          </View>
        ) : null}
        <View style={styles.header}>
          <Pressable onPress={back} hitSlop={10} accessibilityLabel="Back">
            <Feather name="chevron-left" size={24} color="#000" />
          </Pressable>
          <Text style={styles.headerTitle} numberOfLines={1}>
            {title ? `${title} · ${label}` : label}
          </Text>
          <View style={{ width: 24 }} />
        </View>
        <View style={styles.tabs}>
          {SUMMARY_TYPES.map((t) => {
            const active = t.type === type;
            return (
              <Pressable key={t.type} onPress={() => setType(t.type)} style={styles.tab} accessibilityState={{ selected: active }}>
                <Text style={[styles.tabText, active && styles.tabTextActive]}>{t.tab}</Text>
                <View style={[styles.tabLine, active && styles.tabLineActive]} />
              </Pressable>
            );
          })}
        </View>
      </View>

      <ScrollView contentContainerStyle={[styles.content, { paddingBottom: insets.bottom + 110 }]}>
        {upTo ? <Text style={styles.badge}>Spoiler-free up to chapter {upTo}</Text> : null}

        {state.status === "loading" ? (
          <View style={styles.waiting}>
            <ActivityIndicator color="#000" />
            <Text style={styles.waitingTitle}>
              {state.step === "queued"
                ? "Waiting for another summary to finish…"
                : state.step === "polishing"
                  ? "Polishing the summary…"
                  : "Writing the summary…"}
            </Text>
            <Text style={styles.waitingText}>
              The model reads the book and checks every sentence against it. A whole book can take a minute or more the
              first time; after that it opens instantly.
            </Text>
          </View>
        ) : state.status === "failed" ? (
          <View style={styles.waiting}>
            <Feather name="alert-circle" size={22} color="#000" />
            <Text style={styles.waitingTitle}>{"Couldn't make this summary"}</Text>
            <Text style={styles.waitingText}>{state.error}</Text>
            <Pressable style={styles.outline} onPress={() => setAttempt((a) => a + 1)}>
              <Text style={styles.outlineText}>Try again</Text>
            </Pressable>
          </View>
        ) : (
          <>
            {state.summary.detailed ? <Text style={styles.quality}>Detailed summary</Text> : null}
            {/* the polished text only; the extracted original is shown just when polishing hasn't worked (yet) */}
            {(state.summary.refined_summary ? markdownSections(state.summary.refined_summary) : state.summary.sections).map((s, i) => (
            <View key={`${s.heading}-${i}`} style={styles.section}>
              {s.heading ? <Text style={styles.heading}>{s.heading}</Text> : null}
              {s.paragraphs.map((p, j) => (
                <Text key={j} style={styles.paragraph}>
                  {plain(p)}
                </Text>
              ))}
            </View>
          ))}
          </>
        )}
      </ScrollView>

      <View style={[styles.footer, { paddingBottom: insets.bottom + 16 }]}>
        <Pressable onPress={back} style={({ pressed }) => [styles.primary, pressed && { opacity: 0.85 }]}>
          <Feather name="book-open" size={17} color="#FFF" />
          <Text style={styles.primaryText}>Back to the book</Text>
        </Pressable>
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  screen: { flex: 1, backgroundColor: "#FFF" },
  top: { borderBottomWidth: StyleSheet.hairlineWidth, borderBottomColor: "#E2E2E2", backgroundColor: "#FFF" },
  progressTrack: { position: "absolute", left: 0, right: 0, top: 0, height: 3, backgroundColor: "#EEE", overflow: "hidden" },
  progressBar: { width: 120, height: 3, backgroundColor: "#000" },
  header: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
    paddingHorizontal: 16,
    paddingVertical: 8,
    maxWidth: 720,
    width: "100%",
    alignSelf: "center",
  },
  headerTitle: { flex: 1, fontFamily: serif.bold, fontSize: 18, color: "#000", textAlign: "center", marginHorizontal: 8 },
  tabs: { flexDirection: "row", paddingHorizontal: 12, maxWidth: 720, width: "100%", alignSelf: "center" },
  tab: { flex: 1, alignItems: "center", paddingTop: 6 },
  tabText: { fontFamily: fonts.medium, fontSize: 13, color: "#8A8A8A", paddingBottom: 8 },
  tabTextActive: { color: "#000", fontFamily: fonts.semibold },
  tabLine: { height: 2, alignSelf: "stretch", marginHorizontal: 12, backgroundColor: "transparent" },
  tabLineActive: { backgroundColor: "#000" },
  content: { paddingHorizontal: 22, paddingTop: 18, maxWidth: 720, width: "100%", alignSelf: "center" },
  quality: { fontFamily: serif.italic, fontSize: 12, color: "#6B6B6B", textAlign: "center", marginBottom: 10 },
  badge: {
    alignSelf: "center",
    fontFamily: fonts.medium,
    fontSize: 11,
    color: "#000",
    backgroundColor: "#F1F1F1",
    borderRadius: 999,
    paddingHorizontal: 12,
    paddingVertical: 4,
    marginBottom: 14,
    overflow: "hidden",
  },
  waiting: { alignItems: "center", gap: 10, paddingVertical: 48, paddingHorizontal: 12 },
  waitingTitle: { fontFamily: serif.bold, fontSize: 18, color: "#000", textAlign: "center" },
  waitingText: { fontFamily: fonts.regular, fontSize: 13, lineHeight: 20, color: "#6B6B6B", textAlign: "center" },
  outline: { marginTop: 8, borderWidth: 1.5, borderColor: "#000", borderRadius: 999, paddingHorizontal: 18, paddingVertical: 8 },
  outlineText: { fontFamily: fonts.semibold, fontSize: 13, color: "#000" },
  section: { marginBottom: 22 },
  heading: { fontFamily: serif.bold, fontSize: 21, lineHeight: 28, color: "#000", marginBottom: 8 },
  paragraph: { fontFamily: serif.regular, fontSize: 16, lineHeight: 26, color: "#000", marginBottom: 10 },
  footer: {
    position: "absolute",
    left: 0,
    right: 0,
    bottom: 0,
    paddingHorizontal: 20,
    paddingTop: 12,
    backgroundColor: "rgba(255,255,255,0.96)",
    borderTopWidth: StyleSheet.hairlineWidth,
    borderTopColor: "#E2E2E2",
  },
  primary: {
    height: 50,
    borderRadius: 14,
    backgroundColor: "#000",
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "center",
    gap: 10,
    maxWidth: 680,
    width: "100%",
    alignSelf: "center",
  },
  primaryText: { fontFamily: fonts.semibold, fontSize: 15, color: "#FFF" },
});
