import { useState } from "react";
import { ActivityIndicator, Pressable, StyleSheet, Text, View, type StyleProp, type ViewStyle } from "react-native";
import { router } from "expo-router";
import { Feather } from "@expo/vector-icons";

import { Image } from "expo-image";

import { api, avatarUrl, type Person } from "@/lib/api";
import { useAuth } from "@/lib/auth";
import { useChat } from "@/lib/chat";
import { initials } from "@/lib/format";
import { fonts, serif } from "@/lib/theme";

export const openProfile = (username: string) => router.push({ pathname: "/profile/[username]", params: { username } });

// Profile picture in a circle; black with white serif initials when there is none (or it fails to load)
export function Avatar({ name, path, size = 40 }: { name: string; path?: string | null; size?: number }) {
  const [failed, setFailed] = useState<string | null>(null);
  const uri = avatarUrl(path);
  const round = { width: size, height: size, borderRadius: size / 2 };
  if (uri && failed !== uri) {
    return (
      <Image
        source={uri}
        style={[styles.photo, round]}
        contentFit="cover"
        transition={150}
        onError={() => setFailed(uri)}
        accessibilityLabel={`${name}'s profile picture`}
      />
    );
  }
  return (
    <View style={[styles.avatar, round]}>
      <Text style={[styles.avatarText, { fontSize: size * 0.38 }]}>{initials(name)}</Text>
    </View>
  );
}

// Follow ↔ Following, instant like a public Instagram account. Signed out → sign in.
export function FollowButton({
  username,
  initial,
  onChange,
  wide,
}: {
  username: string;
  initial: boolean;
  onChange?: (isFollowing: boolean, followers: number) => void;
  wide?: boolean;
}) {
  const { user } = useAuth();
  const [following, setFollowing] = useState(initial);
  const [busy, setBusy] = useState(false);

  const toggle = async () => {
    if (!user) return router.push("/login");
    setBusy(true);
    try {
      const r = following ? await api.unfollow(username) : await api.follow(username);
      setFollowing(r.isFollowing);
      onChange?.(r.isFollowing, r.followers);
    } catch {
      // stays as it was
    } finally {
      setBusy(false);
    }
  };

  return (
    <Pressable
      onPress={toggle}
      disabled={busy}
      style={[styles.follow, following ? styles.following : styles.notFollowing, wide && { flex: 1 }]}
      accessibilityLabel={following ? `Unfollow @${username}` : `Follow @${username}`}
    >
      {busy ? (
        <ActivityIndicator size="small" color={following ? "#000" : "#FFF"} />
      ) : (
        <Text style={[styles.followText, following && { color: "#000" }]}>{following ? "Following" : "Follow"}</Text>
      )}
    </Pressable>
  );
}

// A person in search results and follower lists
export function PersonRow({ person }: { person: Person }) {
  return (
    <Pressable onPress={() => openProfile(person.username)} style={({ pressed }) => [styles.row, pressed && { opacity: 0.7 }]}>
      <Avatar name={person.displayName} path={person.avatarPath} size={48} />
      <View style={{ flex: 1 }}>
        <View style={styles.nameRow}>
          <Text style={styles.name} numberOfLines={1}>
            {person.displayName}
          </Text>
          {person.role === "author" ? <Feather name="feather" size={13} color="#000" accessibilityLabel="Author" /> : null}
        </View>
        <Text style={styles.handle} numberOfLines={1}>
          @{person.username} · {person.followers} {person.followers === 1 ? "follower" : "followers"}
        </Text>
      </View>
      {person.isMe ? <Text style={styles.you}>You</Text> : <FollowButton username={person.username} initial={person.isFollowing} />}
    </Pressable>
  );
}

// Red circle for unread messages: the count, or a plain dot when `dot` is set. Nothing when count is 0.
export function UnreadBadge({ count, dot, style }: { count: number; dot?: boolean; style?: StyleProp<ViewStyle> }) {
  if (count <= 0) return null;
  if (dot) return <View style={[styles.dot, style]} accessibilityLabel={`${count} unread`} />;
  return (
    <View style={[styles.badge, style]} accessibilityLabel={`${count} unread`}>
      <Text style={styles.badgeText}>{count > 9 ? "9+" : count}</Text>
    </View>
  );
}

// Paper-plane icon with the unread count, top-right like Instagram
export function MessagesButton() {
  const { user } = useAuth();
  const { unread } = useChat();
  return (
    <Pressable
      onPress={() => router.push(user ? "/messages" : "/login")}
      hitSlop={8}
      style={styles.msgButton}
      accessibilityLabel={unread ? `Messages, ${unread} unread` : "Messages"}
    >
      <Feather name="send" size={20} color="#000" />
      <UnreadBadge count={unread} style={styles.corner} />
    </Pressable>
  );
}

const styles = StyleSheet.create({
  avatar: { backgroundColor: "#000", alignItems: "center", justifyContent: "center" },
  photo: { backgroundColor: "#E6E6E4" },
  avatarText: { fontFamily: serif.bold, color: "#FFF" },
  follow: { minWidth: 96, height: 34, borderRadius: 10, alignItems: "center", justifyContent: "center", paddingHorizontal: 14 },
  notFollowing: { backgroundColor: "#000" },
  following: { backgroundColor: "#FFF", borderWidth: 1, borderColor: "#000" },
  followText: { fontFamily: fonts.semibold, fontSize: 13, color: "#FFF" },
  row: { flexDirection: "row", alignItems: "center", gap: 12, paddingVertical: 10 },
  nameRow: { flexDirection: "row", alignItems: "center", gap: 6 },
  name: { fontFamily: serif.bold, fontSize: 16, color: "#000", flexShrink: 1 },
  handle: { fontFamily: fonts.regular, fontSize: 12, color: "#6B6B6B", marginTop: 1 },
  you: { fontFamily: fonts.medium, fontSize: 12, color: "#8A8A8A" },
  msgButton: {
    width: 40,
    height: 40,
    borderRadius: 20,
    backgroundColor: "#FFF",
    alignItems: "center",
    justifyContent: "center",
    borderWidth: 1,
    borderColor: "#E2E2E0",
  },
  corner: { position: "absolute", top: -3, right: -3 },
  dot: { width: 10, height: 10, borderRadius: 5, backgroundColor: "#E0245E", borderWidth: 1.5, borderColor: "#FFF" },
  badge: {
    minWidth: 18,
    height: 18,
    borderRadius: 9,
    paddingHorizontal: 4,
    backgroundColor: "#E0245E",
    alignItems: "center",
    justifyContent: "center",
  },
  badgeText: { fontFamily: fonts.bold, fontSize: 10, color: "#FFF" },
});
