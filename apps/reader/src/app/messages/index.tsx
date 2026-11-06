import { useCallback, useEffect, useState } from "react";
import { ActivityIndicator, FlatList, Pressable, StyleSheet, Text, TextInput, View } from "react-native";
import { router, useFocusEffect } from "expo-router";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import { Feather } from "@expo/vector-icons";

import { api, type Conversation, type Message, type Person } from "@/lib/api";
import { useAuth } from "@/lib/auth";
import { useChat } from "@/lib/chat";
import { Avatar, UnreadBadge } from "@/components/People";
import { timeAgo } from "@/lib/format";
import { fonts, noOutline, page, serif } from "@/lib/theme";

const openChat = (id: string) => router.push({ pathname: "/messages/[id]", params: { id } });

// Inbox: every conversation, newest first, updated live
export default function Messages() {
  const insets = useSafeAreaInsets();
  const { user } = useAuth();
  const { socket, refreshUnread } = useChat();
  const [list, setList] = useState<Conversation[] | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [composing, setComposing] = useState(false);

  useFocusEffect(
    useCallback(() => {
      let alive = true;
      api
        .conversations()
        .then((c) => alive && setList(c))
        .catch((e) => alive && setError(e instanceof Error ? e.message : String(e)));
      refreshUnread();
      return () => {
        alive = false;
      };
    }, [refreshUnread])
  );

  // A new message moves its conversation to the top
  useEffect(() => {
    if (!socket || !user) return;
    const onMessage = ({ conversationId, message }: { conversationId: string; message: Message }) => {
      setList((cur) => {
        if (!cur) return cur;
        const c = cur.find((x) => x.id === conversationId);
        if (!c) {
          api.conversations().then(setList).catch(() => {});
          return cur;
        }
        const updated = {
          ...c,
          lastMessage: { text: message.text, senderId: message.senderId, createdAt: message.createdAt },
          unread: c.unread + (message.senderId === user.id ? 0 : 1),
        };
        return [updated, ...cur.filter((x) => x.id !== conversationId)];
      });
    };
    // unsent: the preview and unread count change, so reload the list
    const onDeleted = () => {
      api.conversations().then(setList).catch(() => {});
    };
    socket.on("message:new", onMessage);
    socket.on("message:deleted", onDeleted);
    return () => {
      socket.off("message:new", onMessage);
      socket.off("message:deleted", onDeleted);
    };
  }, [socket, user]);

  if (!user) {
    return (
      <View style={[styles.center, { paddingTop: insets.top }]}>
        <Text style={styles.empty}>Sign in to message other readers.</Text>
        <Pressable onPress={() => router.push("/login")} style={styles.primary}>
          <Text style={styles.primaryText}>Sign in</Text>
        </Pressable>
      </View>
    );
  }

  return (
    <View style={styles.screen}>
      <View style={[styles.header, { paddingTop: insets.top + 10 }]}>
        <Pressable onPress={() => (router.canGoBack() ? router.back() : router.replace("/"))} hitSlop={10} accessibilityLabel="Back">
          <Feather name="chevron-left" size={26} color="#000" />
        </Pressable>
        <Text style={styles.headerTitle}>{user.username}</Text>
        <Pressable onPress={() => setComposing((c) => !c)} hitSlop={10} accessibilityLabel="New message">
          <Feather name={composing ? "x" : "edit"} size={21} color="#000" />
        </Pressable>
      </View>

      {composing ? <NewMessage /> : null}

      <FlatList
        data={list ?? []}
        keyExtractor={(c) => c.id}
        contentContainerStyle={styles.list}
        ListHeaderComponent={<Text style={styles.section}>Messages</Text>}
        ListEmptyComponent={
          list === null ? (
            error ? (
              <Text style={styles.empty}>{error}</Text>
            ) : (
              <ActivityIndicator color="#000" style={{ marginTop: 30 }} />
            )
          ) : (
            <Text style={styles.empty}>No messages yet. Tap the pencil to start a conversation.</Text>
          )
        }
        renderItem={({ item }) => {
          const unread = item.unread > 0;
          const mine = item.lastMessage?.senderId === user.id;
          return (
            <Pressable onPress={() => openChat(item.id)} style={({ pressed }) => [styles.row, pressed && { opacity: 0.7 }]}>
              <Avatar name={item.user.displayName} path={item.user.avatarPath} size={52} />
              <View style={{ flex: 1 }}>
                <Text style={[styles.name, unread && { fontFamily: serif.black }]} numberOfLines={1}>
                  {item.user.displayName}
                </Text>
                <Text style={[styles.preview, unread && styles.previewUnread]} numberOfLines={1}>
                  {item.lastMessage ? `${mine ? "You: " : ""}${item.lastMessage.text} · ${timeAgo(item.lastMessage.createdAt)}` : "Say hello"}
                </Text>
              </View>
              <UnreadBadge count={item.unread} />
            </Pressable>
          );
        }}
      />
    </View>
  );
}

// "To:" search: pick someone to start or continue a conversation with
function NewMessage() {
  const [q, setQ] = useState("");
  const [answer, setAnswer] = useState<{ q: string; people: Person[] } | null>(null);
  const people = answer?.q === q.trim() ? answer.people.filter((p) => !p.isMe) : [];

  useEffect(() => {
    const term = q.trim();
    if (!term) return;
    let alive = true;
    const t = setTimeout(() => {
      api
        .people(term)
        .then((r) => alive && setAnswer({ q: term, people: r.results }))
        .catch(() => {});
    }, 250);
    return () => {
      alive = false;
      clearTimeout(t);
    };
  }, [q]);

  const start = async (username: string) => {
    const c = await api.openConversation(username);
    openChat(c.id);
  };

  return (
    <View style={styles.compose}>
      <View style={styles.toRow}>
        <Text style={styles.to}>To:</Text>
        <TextInput
          value={q}
          onChangeText={setQ}
          placeholder="Search a name or @username"
          placeholderTextColor="#9A9A9A"
          style={styles.toInput}
          autoFocus
          autoCapitalize="none"
          autoCorrect={false}
        />
      </View>
      {people.map((p) => (
        <Pressable key={p.id} onPress={() => start(p.username)} style={styles.row}>
          <Avatar name={p.displayName} path={p.avatarPath} size={40} />
          <View style={{ flex: 1 }}>
            <Text style={styles.name}>{p.displayName}</Text>
            <Text style={styles.preview}>@{p.username}</Text>
          </View>
          <Feather name="send" size={17} color="#000" />
        </Pressable>
      ))}
    </View>
  );
}

const styles = StyleSheet.create({
  screen: { flex: 1, backgroundColor: "#FFF" },
  center: { flex: 1, alignItems: "center", justifyContent: "center", gap: 14, backgroundColor: page },
  header: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
    paddingHorizontal: 16,
    paddingBottom: 10,
    maxWidth: 680,
    width: "100%",
    alignSelf: "center",
  },
  headerTitle: { fontFamily: fonts.bold, fontSize: 17, color: "#000" },
  list: { paddingHorizontal: 16, paddingBottom: 40, maxWidth: 680, width: "100%", alignSelf: "center" },
  section: { fontFamily: fonts.bold, fontSize: 15, color: "#000", marginTop: 8, marginBottom: 6 },
  row: { flexDirection: "row", alignItems: "center", gap: 12, paddingVertical: 9 },
  name: { fontFamily: serif.bold, fontSize: 15, color: "#000" },
  preview: { fontFamily: fonts.regular, fontSize: 13, color: "#8A8A8A", marginTop: 1 },
  previewUnread: { fontFamily: fonts.semibold, color: "#000" },
  empty: { fontFamily: serif.italic, fontSize: 15, color: "#6B6B6B", textAlign: "center", marginTop: 30, paddingHorizontal: 30 },
  primary: { backgroundColor: "#000", borderRadius: 999, paddingHorizontal: 22, paddingVertical: 10 },
  primaryText: { fontFamily: fonts.semibold, fontSize: 14, color: "#FFF" },
  compose: {
    paddingHorizontal: 16,
    paddingBottom: 8,
    borderBottomWidth: StyleSheet.hairlineWidth,
    borderBottomColor: "#DADADA",
    maxWidth: 680,
    width: "100%",
    alignSelf: "center",
  },
  toRow: { flexDirection: "row", alignItems: "center", gap: 8, paddingVertical: 6 },
  to: { fontFamily: fonts.semibold, fontSize: 15, color: "#000" },
  toInput: { flex: 1, fontFamily: fonts.regular, fontSize: 15, color: "#000", paddingVertical: 8, ...noOutline },
});
