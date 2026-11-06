import { useEffect, useState } from "react";
import { ActivityIndicator, FlatList, Pressable, StyleSheet, Text, TextInput, useWindowDimensions, View } from "react-native";
import { router, useLocalSearchParams } from "expo-router";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import { Feather } from "@expo/vector-icons";

import { api, type BookCard, type Person } from "@/lib/api";
import { BookCover } from "@/components/BookCover";
import { Chips } from "@/components/Chips";
import { FloatingNav } from "@/components/FloatingNav";
import { PersonRow } from "@/components/People";
import { GENRES } from "@/lib/genres";
import { fonts, noOutline, page, serif } from "@/lib/theme";

const DEBOUNCE_MS = 250;

type Mode = "books" | "people";
type Answer = { key: string; books?: BookCard[]; people?: Person[] };

export default function Search() {
  const insets = useSafeAreaInsets();
  const { width } = useWindowDimensions();
  const params = useLocalSearchParams<{ mode?: Mode }>();
  const [mode, setMode] = useState<Mode>(params.mode === "people" ? "people" : "books");
  const [q, setQ] = useState("");
  const [genre, setGenre] = useState<string | null>(null);
  // Results are kept with the query they answer: a newer query shows "loading" until its own results arrive
  const [answer, setAnswer] = useState<Answer | null>(null);
  const key =
    mode === "people"
      ? q.trim()
        ? `people|${q.trim()}`
        : null
      : q.trim() || genre
        ? `books|${q.trim()}|${genre ?? ""}`
        : null;
  const current = key && answer?.key === key ? answer : null;
  const loading = key !== null && current === null;

  // 3 columns on phones, more on wide screens
  const columns = Math.max(3, Math.min(6, Math.floor(Math.min(width, 1000) / 130)));
  const coverWidth = (Math.min(width, 1000) - 40 - (columns - 1) * 14) / columns;

  useEffect(() => {
    if (!key) return;
    let alive = true;
    const t = setTimeout(() => {
      const request =
        mode === "people"
          ? api.people(q.trim()).then((r) => ({ key, people: r.results }))
          : api.search(q.trim(), genre).then((r) => ({ key, books: r.results }));
      request
        .then((a) => alive && setAnswer(a))
        .catch(() => alive && setAnswer({ key, books: [], people: [] }));
    }, DEBOUNCE_MS);
    return () => {
      alive = false;
      clearTimeout(t);
    };
  }, [key, mode, q, genre]);

  const header = loading ? (
    <ActivityIndicator color="#000" style={{ marginVertical: 16 }} />
  ) : current ? (
    <Text style={styles.count}>
      {mode === "people"
        ? `${current.people?.length ?? 0} ${current.people?.length === 1 ? "person" : "people"}`
        : `${current.books?.length ?? 0} ${current.books?.length === 1 ? "book" : "books"}`}
    </Text>
  ) : (
    <Text style={styles.hint}>
      {mode === "people" ? "Find readers and authors by name or @username." : "Try “Doyle”, “vampire” or pick a genre."}
    </Text>
  );

  return (
    <View style={[styles.screen, { paddingTop: insets.top + 24 }]}>
      <View style={styles.top}>
        <Text style={styles.title}>Search</Text>

        <View style={styles.switch}>
          {(["books", "people"] as const).map((m) => (
            <Pressable key={m} onPress={() => setMode(m)} style={[styles.switchItem, mode === m && styles.switchOn]}>
              <Feather name={m === "books" ? "book" : "users"} size={14} color={mode === m ? "#FFF" : "#000"} />
              <Text style={[styles.switchText, mode === m && { color: "#FFF" }]}>{m === "books" ? "Books" : "People"}</Text>
            </Pressable>
          ))}
        </View>

        <View style={styles.inputRow}>
          <Feather name="search" size={18} color="#000" />
          <TextInput
            value={q}
            onChangeText={setQ}
            placeholder={mode === "people" ? "Name or @username" : "Title, author or subject"}
            placeholderTextColor="#9A9A9A"
            style={styles.input}
            autoFocus
            autoCorrect={false}
            autoCapitalize="none"
            returnKeyType="search"
          />
          {q ? (
            <Pressable onPress={() => setQ("")} hitSlop={8} accessibilityLabel="Clear search">
              <Feather name="x" size={18} color="#000" />
            </Pressable>
          ) : null}
        </View>
        {mode === "books" ? (
          <Chips scroll options={GENRES} selected={genre ? [genre] : []} onToggle={(g) => setGenre((cur) => (cur === g ? null : g))} />
        ) : null}
      </View>

      {mode === "people" ? (
        <FlatList
          data={current?.people ?? []}
          keyExtractor={(p) => p.id}
          contentContainerStyle={[styles.grid, { paddingBottom: insets.bottom + 120 }]}
          ListHeaderComponent={header}
          renderItem={({ item }) => <PersonRow person={item} />}
        />
      ) : (
        <FlatList
          key={columns}
          data={current?.books ?? []}
          numColumns={columns}
          keyExtractor={(b) => b.id}
          columnWrapperStyle={{ gap: 14 }}
          contentContainerStyle={[styles.grid, { paddingBottom: insets.bottom + 120 }]}
          ListHeaderComponent={header}
          renderItem={({ item }) => (
            <Pressable
              onPress={() => router.push({ pathname: "/book/[id]", params: { id: item.id } })}
              style={({ pressed }) => [{ width: coverWidth, marginBottom: 18 }, pressed && { opacity: 0.7 }]}
            >
              <BookCover title={item.title} author={item.authors[0]} coverUrl={item.coverUrl} width={coverWidth} />
              <Text style={styles.bookTitle} numberOfLines={2}>
                {item.title}
              </Text>
              <Text style={styles.author} numberOfLines={1}>
                {item.authors[0]}
              </Text>
            </Pressable>
          )}
        />
      )}
      <FloatingNav />
    </View>
  );
}

const styles = StyleSheet.create({
  screen: { flex: 1, backgroundColor: page, overflow: "hidden" },
  top: { paddingHorizontal: 20, gap: 14, maxWidth: 1000, width: "100%", alignSelf: "center" },
  title: { fontFamily: serif.bold, fontSize: 34, color: "#000" },
  switch: { flexDirection: "row", backgroundColor: "#E7E7E5", borderRadius: 999, padding: 4 },
  switchItem: { flex: 1, flexDirection: "row", gap: 6, alignItems: "center", justifyContent: "center", paddingVertical: 8, borderRadius: 999 },
  switchOn: { backgroundColor: "#000" },
  switchText: { fontFamily: fonts.semibold, fontSize: 13, color: "#000" },
  inputRow: {
    flexDirection: "row",
    alignItems: "center",
    gap: 10,
    backgroundColor: "#FFF",
    borderWidth: 1,
    borderColor: "#DADADA",
    borderRadius: 14,
    paddingHorizontal: 14,
  },
  // no browser focus ring on the web: the black-and-white field shows focus by its caret
  input: { flex: 1, fontFamily: fonts.regular, fontSize: 15, color: "#000", paddingVertical: 12, ...noOutline },
  grid: { paddingHorizontal: 20, paddingTop: 16, maxWidth: 1000, width: "100%", alignSelf: "center" },
  count: { fontFamily: fonts.medium, fontSize: 12, color: "#8A8A8A", marginBottom: 12 },
  hint: { fontFamily: serif.italic, fontSize: 15, color: "#6B6B6B", marginTop: 8 },
  bookTitle: { fontFamily: serif.bold, fontSize: 13, lineHeight: 17, color: "#000", marginTop: 8 },
  author: { fontFamily: fonts.regular, fontSize: 11, color: "#8A8A8A", marginTop: 2 },
});
