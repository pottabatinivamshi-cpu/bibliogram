import { useCallback, useState } from "react";
import { ActivityIndicator, Pressable, ScrollView, StyleSheet, Text, View } from "react-native";
import { router, useFocusEffect } from "expo-router";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import { Feather } from "@expo/vector-icons";

import { api, type Recommendation } from "@/lib/api";
import { BookCover } from "@/components/BookCover";
import { FloatingNav } from "@/components/FloatingNav";
import { loadHistory } from "@/lib/history";
import { useAuth } from "@/lib/auth";
import { fonts, page, serif } from "@/lib/theme";
import { genreColor } from "@/lib/genreColors";

export default function ForYou() {
  const insets = useSafeAreaInsets();
  const { user } = useAuth();
  const [recs, setRecs] = useState<Recommendation[] | null>(null);
  const [opened, setOpened] = useState(0);
  const [error, setError] = useState<string | null>(null);

  // Refresh every time the screen is shown: opening a book changes the picks.
  // Signed in: from the account's likes, reading and favourite genres; otherwise from books opened on this device.
  useFocusEffect(
    useCallback(() => {
      let alive = true;
      const picks = user
        ? api.myRecommendations(12)
        : loadHistory().then((history) => {
            if (alive) setOpened(Object.keys(history).length);
            return api.recommend(history, [], 12);
          });
      picks
        .then((r) => alive && (setRecs(r.recommendations), setError(null)))
        .catch((e) => alive && setError(e instanceof Error ? e.message : String(e)));
      return () => {
        alive = false;
      };
    }, [user])
  );

  return (
    <View style={styles.screen}>
      <ScrollView contentContainerStyle={[styles.content, { paddingTop: insets.top + 36, paddingBottom: insets.bottom + 120 }]}>
        <Text style={styles.title}>For You</Text>
        <Text style={styles.sub}>
          {user
            ? "From the books you read and like, and your favourite genres"
            : opened
              ? `Based on the ${opened} book${opened === 1 ? "" : "s"} you opened`
              : "Open a few books and these picks will learn your taste"}
        </Text>

        {error ? (
          <Text style={styles.sub}>{error}</Text>
        ) : !recs ? (
          <ActivityIndicator color="#000" style={{ marginTop: 40 }} />
        ) : (
          recs.map((b) => (
            <Pressable
              key={b.id}
              onPress={() => router.push({ pathname: "/book/[id]", params: { id: b.id } })}
              style={({ pressed }) => [styles.row, { backgroundColor: genreColor(b.genres).soft }, pressed && { opacity: 0.7 }]}
            >
              <BookCover title={b.title} author={b.authors[0]} coverUrl={b.coverUrl} width={64} />
              <View style={styles.meta}>
                <Text style={styles.bookTitle} numberOfLines={2}>
                  {b.title}
                </Text>
                <Text style={styles.author} numberOfLines={1}>
                  {b.authors.join(", ")}
                </Text>
                {b.reasons.slice(0, 2).map((r) => (
                  <Text key={r} style={styles.reason} numberOfLines={2}>
                    {r}
                  </Text>
                ))}
              </View>
              <Feather name="chevron-right" size={18} color="#000" />
            </Pressable>
          ))
        )}
      </ScrollView>
      <FloatingNav />
    </View>
  );
}

const styles = StyleSheet.create({
  screen: { flex: 1, backgroundColor: page, overflow: "hidden" },
  content: { paddingHorizontal: 22, maxWidth: 720, width: "100%", alignSelf: "center" },
  title: { fontFamily: serif.bold, fontSize: 36, color: "#000" },
  sub: { fontFamily: serif.italic, fontSize: 14, color: "#6B6B6B", marginTop: 4, marginBottom: 18 },
  row: {
    flexDirection: "row",
    alignItems: "center",
    gap: 16,
    padding: 14,
    marginBottom: 12,
    borderRadius: 18,
  },
  meta: { flex: 1, gap: 2 },
  bookTitle: { fontFamily: serif.bold, fontSize: 16, lineHeight: 21, color: "#000" },
  author: { fontFamily: fonts.regular, fontSize: 12, color: "#6B6B6B" },
  reason: { fontFamily: serif.italic, fontSize: 12, lineHeight: 17, color: "#3A3A3A", marginTop: 3 },
});
