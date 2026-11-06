import { useCallback, useEffect, useState } from "react";
import { ActivityIndicator, Pressable, RefreshControl, ScrollView, StyleSheet, Text, View } from "react-native";
import { useSafeAreaInsets } from "react-native-safe-area-context";

import { api, API_URL, type Shelf } from "@/lib/api";
import { GenreShelf } from "@/components/GenreShelf";
import { FloatingNav } from "@/components/FloatingNav";
import { MessagesButton } from "@/components/People";
import { Welcome } from "@/components/Welcome";
import { markWelcomeDone, welcomeDone } from "@/lib/welcome";
import { fonts, page, serif } from "@/lib/theme";

// The welcome screen opens only when the app starts on Home (see lib/welcome.ts)
export default function Start() {
  const [started, setStarted] = useState(welcomeDone);
  if (!started) {
    return (
      <Welcome
        onStart={() => {
          markWelcomeDone();
          setStarted(true);
        }}
      />
    );
  }
  return <Home />;
}

function Home() {
  const insets = useSafeAreaInsets();
  const [shelves, setShelves] = useState<Shelf[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  const load = useCallback(
    () =>
      api
        .shelves()
        .then((res) => {
          setError(null);
          setShelves(res.shelves);
        })
        .catch((e) => setError(e instanceof Error ? e.message : String(e)))
        .finally(() => setLoading(false)),
    []
  );

  useEffect(() => {
    load();
  }, [load]);

  return (
    <View style={styles.screen}>
      <ScrollView
        contentContainerStyle={[styles.content, { paddingTop: insets.top + 12, paddingBottom: insets.bottom + 120 }]}
        refreshControl={<RefreshControl refreshing={false} onRefresh={load} tintColor="#000" />}
      >
        {/* own row, so the tagline can never run under it */}
        <View style={styles.inbox}>
          <MessagesButton />
        </View>
        <View style={styles.header}>
          <Text style={styles.kicker}>Born into one world. Free to live in many.</Text>
          <Text style={styles.brand} numberOfLines={1} adjustsFontSizeToFit>
            BIBLIOGRAM
          </Text>
        </View>

        {loading ? (
          <ActivityIndicator color="#000" style={{ marginTop: 40 }} />
        ) : error ? (
          <View style={styles.errorBox}>
            <Text style={styles.errorTitle}>{"Can't reach the Bibliogram API"}</Text>
            <Text style={styles.errorText}>{error}</Text>
            <Text style={styles.errorText}>Is the gateway running at {API_URL}?</Text>
            <Pressable style={styles.retry} onPress={load}>
              <Text style={styles.retryText}>Try again</Text>
            </Pressable>
          </View>
        ) : (
          shelves.map((s) => <GenreShelf key={s.genre} shelf={s} />)
        )}
      </ScrollView>
      <FloatingNav />
    </View>
  );
}

const styles = StyleSheet.create({
  screen: { flex: 1, backgroundColor: page, overflow: "hidden" },
  content: { maxWidth: 1100, width: "100%", alignSelf: "center" },
  header: { alignItems: "center", paddingHorizontal: 24, marginBottom: 32 },
  inbox: { flexDirection: "row", justifyContent: "flex-end", paddingHorizontal: 20, marginBottom: 6 },
  kicker: { fontFamily: fonts.medium, fontSize: 14, color: "#111", textAlign: "center" },
  brand: { fontFamily: serif.regular, fontSize: 52, color: "#000", letterSpacing: 1, marginTop: 2 },
  errorBox: { margin: 24, padding: 20, borderRadius: 16, borderWidth: 1, borderColor: "#000", gap: 6 },
  errorTitle: { fontFamily: fonts.bold, fontSize: 16, color: "#000" },
  errorText: { fontFamily: fonts.regular, fontSize: 13, color: "#6B6B6B" },
  retry: {
    marginTop: 10,
    alignSelf: "flex-start",
    backgroundColor: "#000",
    borderRadius: 999,
    paddingHorizontal: 18,
    paddingVertical: 8,
  },
  retryText: { fontFamily: fonts.semibold, color: "#FFF" },
});
