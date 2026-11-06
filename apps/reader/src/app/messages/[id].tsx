import { useCallback, useEffect, useRef, useState } from "react";
import { ActivityIndicator, FlatList, KeyboardAvoidingView, Platform, Pressable, StyleSheet, Text, TextInput, View } from "react-native";
import { router, useLocalSearchParams } from "expo-router";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import { Feather } from "@expo/vector-icons";

import { api, type Message, type User } from "@/lib/api";
import { useAuth } from "@/lib/auth";
import { useChat } from "@/lib/chat";
import { Avatar, openProfile } from "@/components/People";
import { useConfirm } from "@/components/ConfirmDialog";
import { fonts, noOutline, page, serif } from "@/lib/theme";

const TYPING_SHOWN_MS = 3000;
const TYPING_SEND_EVERY_MS = 1500;

const clock = (iso: string) => new Date(iso).toLocaleTimeString(undefined, { hour: "numeric", minute: "2-digit" });
const day = (iso: string) => new Date(iso).toLocaleDateString(undefined, { weekday: "short", day: "numeric", month: "short" });

// One conversation, live over socket.io
export default function Chat() {
  const { id } = useLocalSearchParams<{ id: string }>();
  const insets = useSafeAreaInsets();
  const { user } = useAuth();
  const { socket, refreshUnread, setOpenConversation } = useChat();
  const [confirmDialog, confirm] = useConfirm();
  const [other, setOther] = useState<User | null>(null);
  const [messages, setMessages] = useState<Message[] | null>(null);
  const [more, setMore] = useState(false);
  const [text, setText] = useState("");
  const [typing, setTyping] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const typingTimer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const lastTypingSent = useRef(0);

  const markRead = useCallback(() => {
    api
      .markRead(id)
      .then(refreshUnread)
      .catch(() => {});
  }, [id, refreshUnread]);

  // history + mark read; tell the chat provider this conversation is on screen
  useEffect(() => {
    let alive = true;
    setOpenConversation(id);
    api
      .messages(id)
      .then((r) => {
        if (!alive) return;
        setOther(r.user);
        setMessages(r.messages);
        setMore(r.more);
        markRead();
      })
      .catch((e) => alive && setError(e instanceof Error ? e.message : String(e)));
    return () => {
      alive = false;
      setOpenConversation(null);
    };
  }, [id, markRead, setOpenConversation]);

  // live: new messages and "typing…"
  useEffect(() => {
    if (!socket) return;
    const onMessage = ({ conversationId, message }: { conversationId: string; message: Message }) => {
      if (conversationId !== id) return;
      setMessages((cur) => (cur && !cur.some((m) => m.id === message.id) ? [...cur, message] : cur));
      if (message.senderId !== user?.id) {
        setTyping(false);
        markRead();
      }
    };
    const onTyping = ({ conversationId }: { conversationId: string }) => {
      if (conversationId !== id) return;
      setTyping(true);
      if (typingTimer.current) clearTimeout(typingTimer.current);
      typingTimer.current = setTimeout(() => setTyping(false), TYPING_SHOWN_MS);
    };
    // unsent by either person: gone from both screens
    const onDeleted = ({ conversationId, messageId }: { conversationId: string; messageId: string }) => {
      if (conversationId === id) setMessages((cur) => (cur ? cur.filter((m) => m.id !== messageId) : cur));
    };
    socket.on("message:new", onMessage);
    socket.on("typing", onTyping);
    socket.on("message:deleted", onDeleted);
    return () => {
      socket.off("message:new", onMessage);
      socket.off("typing", onTyping);
      socket.off("message:deleted", onDeleted);
    };
  }, [socket, id, user, markRead]);

  const loadOlder = async () => {
    if (!more || !messages?.length) return;
    const r = await api.messages(id, messages[0].createdAt);
    setMessages((cur) => [...r.messages, ...(cur ?? [])]);
    setMore(r.more);
  };

  const onChange = (v: string) => {
    setText(v);
    const now = Date.now();
    if (socket && v && now - lastTypingSent.current > TYPING_SEND_EVERY_MS) {
      lastTypingSent.current = now;
      socket.emit("typing", { conversationId: id });
    }
  };

  const send = async () => {
    const body = text.trim();
    if (!body) return;
    setText("");
    setError(null);
    const add = (m: Message) => setMessages((cur) => (cur && !cur.some((x) => x.id === m.id) ? [...cur, m] : cur));
    try {
      if (socket?.connected) {
        const ack: { message?: Message; error?: string } = await socket.timeout(8000).emitWithAck("message:send", { conversationId: id, text: body });
        if (ack.error || !ack.message) throw new Error(ack.error ?? "Not sent");
        add(ack.message);
      } else {
        add(await api.sendMessage(id, body)); // no live connection: plain HTTP
      }
    } catch (e) {
      setText(body);
      setError(e instanceof Error ? e.message : "Not sent");
    }
  };

  const unsend = async (m: Message) => {
    const ok = await confirm({
      title: "Unsend this message?",
      message: `It will be removed for you and ${other?.displayName ?? "them"}.`,
      confirmLabel: "Unsend",
      destructive: true,
    });
    if (!ok) return;
    try {
      await api.unsendMessage(id, m.id);
      setMessages((cur) => (cur ? cur.filter((x) => x.id !== m.id) : cur)); // the socket event may arrive too: harmless
    } catch (e) {
      setError(e instanceof Error ? e.message : String(e));
    }
  };

  // newest at the bottom: the list is inverted, so it gets the messages newest-first
  const reversed = [...(messages ?? [])].reverse();

  return (
    <KeyboardAvoidingView style={styles.screen} behavior={Platform.OS === "ios" ? "padding" : undefined}>
      {confirmDialog}
      <View style={[styles.header, { paddingTop: insets.top + 10 }]}>
        <Pressable onPress={() => (router.canGoBack() ? router.back() : router.replace("/messages"))} hitSlop={10} accessibilityLabel="Back">
          <Feather name="chevron-left" size={26} color="#000" />
        </Pressable>
        {other ? (
          <Pressable onPress={() => openProfile(other.username)} style={styles.who}>
            <Avatar name={other.displayName} path={other.avatarPath} size={36} />
            <View>
              <Text style={styles.name}>{other.displayName}</Text>
              <Text style={styles.sub}>{typing ? "typing…" : `@${other.username}`}</Text>
            </View>
          </Pressable>
        ) : (
          <View style={{ flex: 1 }} />
        )}
      </View>

      {messages === null ? (
        <View style={styles.center}>{error ? <Text style={styles.empty}>{error}</Text> : <ActivityIndicator color="#000" />}</View>
      ) : (
        <FlatList
          inverted
          data={reversed}
          keyExtractor={(m) => m.id}
          contentContainerStyle={styles.list}
          onEndReached={loadOlder}
          onEndReachedThreshold={0.3}
          ListFooterComponent={
            other && !more ? (
              <View style={styles.intro}>
                <Avatar name={other.displayName} path={other.avatarPath} size={72} />
                <Text style={styles.introName}>{other.displayName}</Text>
                <Text style={styles.sub}>
                  @{other.username} · {other.role === "author" ? "Author" : "Reader"}
                </Text>
                <Pressable onPress={() => openProfile(other.username)} style={styles.viewProfile}>
                  <Text style={styles.viewProfileText}>View profile</Text>
                </Pressable>
              </View>
            ) : undefined
          }
          renderItem={({ item, index }) => {
            const mine = item.senderId === user?.id;
            const older = reversed[index + 1];
            const newDay = !older || day(older.createdAt) !== day(item.createdAt);
            return (
              <View>
                {newDay ? <Text style={styles.day}>{day(item.createdAt)}</Text> : null}
                <View style={[styles.bubbleRow, mine ? { justifyContent: "flex-end" } : null]}>
                  {/* press and hold your own message to unsend it, like Instagram */}
                  <Pressable
                    onLongPress={mine ? () => unsend(item) : undefined}
                    delayLongPress={400}
                    style={({ pressed }) => [styles.bubble, mine ? styles.mine : styles.theirs, pressed && mine && { opacity: 0.75 }]}
                    accessibilityHint={mine ? "Press and hold to unsend" : undefined}
                  >
                    <Text style={[styles.text, mine && { color: "#FFF" }]}>{item.text}</Text>
                    <Text style={[styles.time, mine && { color: "#BDBDBD" }]}>{clock(item.createdAt)}</Text>
                  </Pressable>
                </View>
              </View>
            );
          }}
        />
      )}

      {typing ? <Text style={styles.typing}>{other?.displayName ?? "They"} is typing…</Text> : null}
      {error && messages ? <Text style={styles.error}>{error}</Text> : null}

      <View style={[styles.inputBar, { paddingBottom: insets.bottom + 10 }]}>
        <TextInput
          value={text}
          onChangeText={onChange}
          placeholder="Message…"
          placeholderTextColor="#9A9A9A"
          style={styles.input}
          multiline
          maxLength={2000}
          onSubmitEditing={send}
          blurOnSubmit={false}
          // desktop browsers: Enter sends, Shift+Enter makes a new line (on phones Enter stays a new line)
          onKeyPress={(e) => {
            const key = e.nativeEvent as unknown as { key?: string; shiftKey?: boolean };
            if (Platform.OS === "web" && key.key === "Enter" && !key.shiftKey) {
              e.preventDefault();
              send();
            }
          }}
        />
        <Pressable onPress={send} disabled={!text.trim()} style={[styles.send, !text.trim() && { opacity: 0.35 }]} accessibilityLabel="Send">
          <Feather name="send" size={17} color="#FFF" />
        </Pressable>
      </View>
    </KeyboardAvoidingView>
  );
}

const styles = StyleSheet.create({
  screen: { flex: 1, backgroundColor: "#FFF" },
  center: { flex: 1, alignItems: "center", justifyContent: "center" },
  header: {
    flexDirection: "row",
    alignItems: "center",
    gap: 10,
    paddingHorizontal: 12,
    paddingBottom: 10,
    borderBottomWidth: StyleSheet.hairlineWidth,
    borderBottomColor: "#DADADA",
  },
  who: { flexDirection: "row", alignItems: "center", gap: 10, flex: 1 },
  name: { fontFamily: serif.bold, fontSize: 16, color: "#000" },
  sub: { fontFamily: fonts.regular, fontSize: 12, color: "#8A8A8A" },
  list: { paddingHorizontal: 14, paddingVertical: 12, maxWidth: 720, width: "100%", alignSelf: "center" },
  intro: { alignItems: "center", gap: 4, paddingVertical: 24 },
  introName: { fontFamily: serif.bold, fontSize: 20, color: "#000", marginTop: 8 },
  viewProfile: { marginTop: 10, backgroundColor: page, borderRadius: 10, paddingHorizontal: 16, paddingVertical: 7 },
  viewProfileText: { fontFamily: fonts.semibold, fontSize: 13, color: "#000" },
  day: { fontFamily: fonts.medium, fontSize: 11, color: "#8A8A8A", textAlign: "center", marginVertical: 10 },
  bubbleRow: { flexDirection: "row", marginVertical: 2 },
  bubble: { maxWidth: "78%", borderRadius: 20, paddingHorizontal: 14, paddingVertical: 8 },
  mine: { backgroundColor: "#000", borderBottomRightRadius: 6 },
  theirs: { backgroundColor: "#EFEFED", borderBottomLeftRadius: 6 },
  text: { fontFamily: fonts.regular, fontSize: 15, lineHeight: 21, color: "#000" },
  time: { fontFamily: fonts.regular, fontSize: 10, color: "#8A8A8A", marginTop: 2, alignSelf: "flex-end" },
  typing: { fontFamily: serif.italic, fontSize: 13, color: "#6B6B6B", paddingHorizontal: 18, paddingBottom: 4 },
  error: { fontFamily: fonts.medium, fontSize: 12, color: "#E0245E", paddingHorizontal: 18, paddingBottom: 4 },
  empty: { fontFamily: serif.italic, fontSize: 15, color: "#6B6B6B", textAlign: "center" },
  inputBar: { flexDirection: "row", alignItems: "flex-end", gap: 10, paddingHorizontal: 12, paddingTop: 8 },
  input: {
    flex: 1,
    maxHeight: 120,
    fontFamily: fonts.regular,
    fontSize: 15,
    color: "#000",
    backgroundColor: page,
    borderRadius: 22,
    paddingHorizontal: 16,
    paddingVertical: 10,
    ...noOutline,
  },
  send: { width: 42, height: 42, borderRadius: 21, backgroundColor: "#000", alignItems: "center", justifyContent: "center" },
});
