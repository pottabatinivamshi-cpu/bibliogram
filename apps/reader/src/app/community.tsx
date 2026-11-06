import { useCallback, useState } from "react";
import { ActivityIndicator, FlatList, Pressable, RefreshControl, StyleSheet, Text, TextInput, View } from "react-native";
import { router, useFocusEffect } from "expo-router";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import { Feather } from "@expo/vector-icons";

import { api, type BookCard, type CommunityItem } from "@/lib/api";
import { useAuth } from "@/lib/auth";
import { BookStrip, PostCard, Stars } from "@/components/CommunityCards";
import { BookPicker } from "@/components/BookPicker";
import { FloatingNav } from "@/components/FloatingNav";
import { Avatar, MessagesButton } from "@/components/People";
import { fonts, noOutline, page, serif } from "@/lib/theme";

type Scope = "following" | "everyone";
const POST_MAX = 1000;

export default function Community() {
  const insets = useSafeAreaInsets();
  const { user, ready } = useAuth();
  // null until chosen: signed-in readers start on Following once the saved sign-in is restored
  const [scope, setScope] = useState<Scope | null>(null);
  const [items, setItems] = useState<CommunityItem[] | null>(null);
  const [next, setNext] = useState<string | null>(null);
  const [loadingMore, setLoadingMore] = useState(false);
  const [error, setError] = useState<string | null>(null);

  // composer
  const [text, setText] = useState("");
  const [book, setBook] = useState<BookCard | null>(null);
  const [picking, setPicking] = useState(false);
  const [posting, setPosting] = useState(false);
  // "review": a book and 1-5 stars are required
  const [mode, setMode] = useState<"post" | "review">("post");
  const [rating, setRating] = useState(0);
  const reviewing = mode === "review";
  const canShare = !!text.trim() && !posting && (!reviewing || (!!book && rating > 0));

  const effectiveScope: Scope = user ? (scope ?? "following") : "everyone";

  const load = useCallback(() => {
    let alive = true;
    if (!ready) return () => {};
    api
      .community(effectiveScope)
      .then((r) => alive && (setItems(r.items), setNext(r.next), setError(null)))
      .catch((e) => alive && setError(e instanceof Error ? e.message : String(e)));
    return () => {
      alive = false;
    };
  }, [effectiveScope, ready]);

  useFocusEffect(load);

  const loadMore = async () => {
    if (!next || loadingMore) return;
    setLoadingMore(true);
    try {
      const r = await api.community(effectiveScope, next);
      setItems((cur) => [...(cur ?? []), ...r.items.filter((i) => !(cur ?? []).some((c) => c.id === i.id))]);
      setNext(r.next);
    } finally {
      setLoadingMore(false);
    }
  };

  const share = async () => {
    setPosting(true);
    try {
      const post = await api.createPost(text.trim(), book?.id, reviewing ? rating : null);
      setItems((cur) => [post, ...(cur ?? [])]);
      setText("");
      setBook(null);
      setRating(0);
    } catch (e) {
      setError(e instanceof Error ? e.message : String(e));
    } finally {
      setPosting(false);
    }
  };

  const composer = user ? (
    <View style={styles.composer}>
      <View style={styles.modeSwitch}>
        {(["post", "review"] as const).map((m) => (
          <Pressable key={m} onPress={() => setMode(m)} style={[styles.modeItem, mode === m && styles.modeOn]}>
            <Feather name={m === "post" ? "edit-3" : "star"} size={13} color={mode === m ? "#FFF" : "#000"} />
            <Text style={[styles.modeText, mode === m && { color: "#FFF" }]}>{m === "post" ? "Post" : "Book review"}</Text>
          </Pressable>
        ))}
      </View>
      <View style={styles.composerRow}>
        <Avatar name={user.displayName} path={user.avatarPath} size={38} />
        <TextInput
          value={text}
          onChangeText={setText}
          placeholder={reviewing ? "What did you think of the book?" : "What are you reading? Share a thought…"}
          placeholderTextColor="#9A9A9A"
          style={styles.composerInput}
          multiline
          maxLength={POST_MAX}
        />
      </View>
      {book ? (
        <View>
          <BookStrip book={book} size={40} />
          <Pressable onPress={() => setBook(null)} style={styles.removeBook} hitSlop={8} accessibilityLabel="Remove book">
            <Feather name="x" size={14} color="#000" />
          </Pressable>
        </View>
      ) : null}
      {reviewing ? (
        <View style={styles.ratingRow}>
          <Text style={styles.ratingLabel}>Your rating</Text>
          <Stars value={rating} onChange={setRating} size={24} />
        </View>
      ) : null}
      <View style={styles.composerActions}>
        <Pressable onPress={() => setPicking(true)} style={styles.addBook}>
          <Feather name="book" size={15} color="#000" />
          <Text style={styles.addBookText}>
            {book ? "Change book" : reviewing ? "Choose the book" : "Add a book"}
          </Text>
        </Pressable>
        <Pressable onPress={share} disabled={!canShare} style={[styles.post, !canShare && { opacity: 0.4 }]}>
          <Text style={styles.postText}>{posting ? "Posting…" : reviewing ? "Share review" : "Post"}</Text>
        </Pressable>
      </View>
    </View>
  ) : (
    <Pressable onPress={() => router.push("/login")} style={styles.join}>
      <Text style={styles.joinTitle}>Join the conversation</Text>
      <Text style={styles.joinText}>Sign in to post, follow readers and message them.</Text>
    </Pressable>
  );

  return (
    <View style={styles.screen}>
      <FlatList
        data={items ?? []}
        keyExtractor={(i) => i.id}
        contentContainerStyle={[styles.content, { paddingTop: insets.top + 20, paddingBottom: insets.bottom + 120 }]}
        refreshControl={<RefreshControl refreshing={false} onRefresh={() => void load()} tintColor="#000" />}
        onEndReached={loadMore}
        onEndReachedThreshold={0.4}
        ListHeaderComponent={
          <View>
            <View style={styles.titleRow}>
              <Text style={styles.title}>Community</Text>
              <MessagesButton />
            </View>
            {user ? (
              <View style={styles.tabs}>
                {(["following", "everyone"] as const).map((s) => (
                  <Pressable key={s} onPress={() => (setScope(s), setItems(null))} style={[styles.tab, effectiveScope === s && styles.tabOn]}>
                    <Text style={[styles.tabText, effectiveScope === s && { color: "#000" }]}>{s === "following" ? "Following" : "Everyone"}</Text>
                  </Pressable>
                ))}
              </View>
            ) : null}
            {composer}
            {error ? <Text style={styles.empty}>{error}</Text> : null}
          </View>
        }
        ListEmptyComponent={
          items === null ? (
            <ActivityIndicator color="#000" style={{ marginTop: 30 }} />
          ) : (
            <View style={styles.emptyBox}>
              <Text style={styles.empty}>
                {effectiveScope === "following"
                  ? "Nothing yet. Follow readers to see their posts and book reviews here."
                  : "No posts yet. Be the first to share a thought or review a book."}
              </Text>
              {effectiveScope === "following" ? (
                <Pressable onPress={() => router.push({ pathname: "/search", params: { mode: "people" } })} style={styles.findPeople}>
                  <Feather name="user-plus" size={15} color="#FFF" />
                  <Text style={styles.findPeopleText}>Find people</Text>
                </Pressable>
              ) : null}
            </View>
          )
        }
        ListFooterComponent={loadingMore ? <ActivityIndicator color="#000" style={{ marginVertical: 16 }} /> : undefined}
        renderItem={({ item }) => (
          <PostCard post={item} onDeleted={(id) => setItems((cur) => (cur ?? []).filter((i) => i.id !== id))} />
        )}
      />
      <BookPicker visible={picking} onClose={() => setPicking(false)} onPick={setBook} />
      <FloatingNav />
    </View>
  );
}

const styles = StyleSheet.create({
  screen: { flex: 1, backgroundColor: page, overflow: "hidden" },
  content: { paddingHorizontal: 16, maxWidth: 680, width: "100%", alignSelf: "center" },
  titleRow: { flexDirection: "row", alignItems: "center", justifyContent: "space-between", marginBottom: 12 },
  title: { fontFamily: serif.bold, fontSize: 34, color: "#000" },
  tabs: { flexDirection: "row", borderBottomWidth: StyleSheet.hairlineWidth, borderBottomColor: "#CFCFCF", marginBottom: 14 },
  tab: { flex: 1, alignItems: "center", paddingVertical: 10, borderBottomWidth: 2, borderBottomColor: "transparent" },
  tabOn: { borderBottomColor: "#000" },
  tabText: { fontFamily: fonts.semibold, fontSize: 13, color: "#9A9A9A" },
  composer: { backgroundColor: "#FFF", borderRadius: 18, borderWidth: 1, borderColor: "#E8E8E6", padding: 14, gap: 12, marginBottom: 16 },
  modeSwitch: { flexDirection: "row", backgroundColor: "#EFEFED", borderRadius: 999, padding: 3, alignSelf: "flex-start" },
  modeItem: { flexDirection: "row", alignItems: "center", gap: 6, borderRadius: 999, paddingHorizontal: 12, paddingVertical: 6 },
  modeOn: { backgroundColor: "#000" },
  modeText: { fontFamily: fonts.semibold, fontSize: 12, color: "#000" },
  ratingRow: { flexDirection: "row", alignItems: "center", justifyContent: "space-between" },
  ratingLabel: { fontFamily: fonts.medium, fontSize: 13, color: "#000" },
  composerRow: { flexDirection: "row", gap: 10, alignItems: "flex-start" },
  composerInput: {
    flex: 1,
    minHeight: 44,
    fontFamily: fonts.regular,
    fontSize: 15,
    color: "#000",
    paddingTop: 10,
    textAlignVertical: "top",
    ...noOutline,
  },
  removeBook: {
    position: "absolute",
    top: 6,
    right: 6,
    width: 22,
    height: 22,
    borderRadius: 11,
    backgroundColor: "#FFF",
    alignItems: "center",
    justifyContent: "center",
  },
  composerActions: { flexDirection: "row", justifyContent: "space-between", alignItems: "center" },
  addBook: { flexDirection: "row", alignItems: "center", gap: 6, paddingVertical: 6 },
  addBookText: { fontFamily: fonts.medium, fontSize: 13, color: "#000" },
  post: { backgroundColor: "#000", borderRadius: 999, paddingHorizontal: 20, paddingVertical: 8 },
  postText: { fontFamily: fonts.semibold, fontSize: 13, color: "#FFF" },
  join: { backgroundColor: "#000", borderRadius: 18, padding: 18, marginBottom: 16, gap: 4 },
  joinTitle: { fontFamily: serif.bold, fontSize: 18, color: "#FFF" },
  joinText: { fontFamily: fonts.regular, fontSize: 13, color: "#CFCFCF" },
  emptyBox: { alignItems: "center", gap: 14 },
  empty: { fontFamily: serif.italic, fontSize: 15, color: "#6B6B6B", textAlign: "center", marginTop: 20, paddingHorizontal: 20 },
  findPeople: { flexDirection: "row", alignItems: "center", gap: 8, backgroundColor: "#000", borderRadius: 999, paddingHorizontal: 18, paddingVertical: 10 },
  findPeopleText: { fontFamily: fonts.semibold, fontSize: 13, color: "#FFF" },
});
