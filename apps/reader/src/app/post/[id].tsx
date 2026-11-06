import { useEffect, useState } from "react";
import { ActivityIndicator, KeyboardAvoidingView, Platform, Pressable, ScrollView, StyleSheet, Text, TextInput, View } from "react-native";
import { router, useLocalSearchParams } from "expo-router";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import { Feather } from "@expo/vector-icons";

import { api, type Comment, type CommunityPost } from "@/lib/api";
import { useAuth } from "@/lib/auth";
import { PostCard } from "@/components/CommunityCards";
import { Avatar, openProfile } from "@/components/People";
import { timeAgo } from "@/lib/format";
import { fonts, noOutline, page, serif } from "@/lib/theme";

// One post with all its comments
export default function PostScreen() {
  const { id } = useLocalSearchParams<{ id: string }>();
  const insets = useSafeAreaInsets();
  const { user } = useAuth();
  const [data, setData] = useState<{ id: string; post: CommunityPost; comments: Comment[] } | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [text, setText] = useState("");
  const [sending, setSending] = useState(false);
  const shown = data?.id === id ? data : null;

  useEffect(() => {
    let alive = true;
    api
      .postDetail(id)
      .then((r) => alive && setData({ id, ...r }))
      .catch((e) => alive && setError(e instanceof Error ? e.message : String(e)));
    return () => {
      alive = false;
    };
  }, [id]);

  const back = () => (router.canGoBack() ? router.back() : router.replace("/community"));

  const send = async () => {
    if (!user) return router.push("/login");
    setSending(true);
    try {
      const c = await api.comment(id, text.trim());
      setData((d) => (d ? { ...d, comments: [...d.comments, c], post: { ...d.post, commentCount: d.post.commentCount + 1 } } : d));
      setText("");
    } catch (e) {
      setError(e instanceof Error ? e.message : String(e));
    } finally {
      setSending(false);
    }
  };

  return (
    <KeyboardAvoidingView style={styles.screen} behavior={Platform.OS === "ios" ? "padding" : undefined}>
      <View style={[styles.header, { paddingTop: insets.top + 10 }]}>
        <Pressable onPress={back} hitSlop={10} accessibilityLabel="Back">
          <Feather name="chevron-left" size={26} color="#000" />
        </Pressable>
        <Text style={styles.headerTitle}>Post</Text>
        <View style={{ width: 26 }} />
      </View>

      <ScrollView contentContainerStyle={styles.content} keyboardShouldPersistTaps="handled">
        {error && !shown ? <Text style={styles.empty}>{error}</Text> : null}
        {!shown ? (
          !error ? <ActivityIndicator color="#000" style={{ marginTop: 30 }} /> : null
        ) : (
          <>
            <PostCard key={shown.post.id + shown.post.commentCount} post={shown.post} detail onDeleted={back} />
            <Text style={styles.section}>
              {shown.comments.length} {shown.comments.length === 1 ? "comment" : "comments"}
            </Text>
            {shown.comments.map((c) => (
              <View key={c.id} style={styles.comment}>
                <Pressable onPress={() => openProfile(c.user.username)}>
                  <Avatar name={c.user.displayName} path={c.user.avatarPath} size={32} />
                </Pressable>
                <View style={styles.bubble}>
                  <Text style={styles.commentName}>
                    {c.user.displayName} <Text style={styles.commentTime}>· {timeAgo(c.createdAt)}</Text>
                  </Text>
                  <Text style={styles.commentText}>{c.text}</Text>
                </View>
              </View>
            ))}
          </>
        )}
      </ScrollView>

      <View style={[styles.inputBar, { paddingBottom: insets.bottom + 10 }]}>
        <TextInput
          value={text}
          onChangeText={setText}
          placeholder={user ? "Add a comment…" : "Sign in to comment"}
          placeholderTextColor="#9A9A9A"
          style={styles.input}
          editable={!!user}
          maxLength={500}
          multiline
        />
        <Pressable
          onPress={send}
          disabled={!text.trim() || sending}
          style={[styles.send, (!text.trim() || sending) && { opacity: 0.35 }]}
          accessibilityLabel="Send comment"
        >
          <Feather name="arrow-up" size={18} color="#FFF" />
        </Pressable>
      </View>
    </KeyboardAvoidingView>
  );
}

const styles = StyleSheet.create({
  screen: { flex: 1, backgroundColor: page },
  header: { flexDirection: "row", alignItems: "center", justifyContent: "space-between", paddingHorizontal: 16, paddingBottom: 10 },
  headerTitle: { fontFamily: serif.bold, fontSize: 18, color: "#000" },
  content: { paddingHorizontal: 16, paddingBottom: 30, maxWidth: 680, width: "100%", alignSelf: "center" },
  section: { fontFamily: fonts.semibold, fontSize: 12, color: "#000", marginVertical: 8 },
  comment: { flexDirection: "row", gap: 10, marginBottom: 12, alignItems: "flex-start" },
  bubble: { flex: 1, backgroundColor: "#FFF", borderRadius: 14, paddingHorizontal: 12, paddingVertical: 8, borderWidth: 1, borderColor: "#E8E8E6" },
  commentName: { fontFamily: fonts.semibold, fontSize: 13, color: "#000" },
  commentTime: { fontFamily: fonts.regular, fontSize: 11, color: "#8A8A8A" },
  commentText: { fontFamily: fonts.regular, fontSize: 14, lineHeight: 20, color: "#000", marginTop: 2 },
  empty: { fontFamily: serif.italic, fontSize: 15, color: "#6B6B6B", textAlign: "center", marginTop: 30 },
  inputBar: {
    flexDirection: "row",
    alignItems: "flex-end",
    gap: 10,
    paddingHorizontal: 16,
    paddingTop: 10,
    backgroundColor: "#FFF",
    borderTopWidth: StyleSheet.hairlineWidth,
    borderTopColor: "#DADADA",
  },
  input: {
    flex: 1,
    maxHeight: 110,
    fontFamily: fonts.regular,
    fontSize: 15,
    color: "#000",
    backgroundColor: page,
    borderRadius: 20,
    paddingHorizontal: 14,
    paddingVertical: 10,
    ...noOutline,
  },
  send: { width: 40, height: 40, borderRadius: 20, backgroundColor: "#000", alignItems: "center", justifyContent: "center" },
});
