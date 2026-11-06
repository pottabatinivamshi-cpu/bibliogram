import { useEffect, useState } from "react";
import { Animated, Platform, Pressable, StyleSheet, Text } from "react-native";
import { router } from "expo-router";
import { Ionicons } from "@expo/vector-icons";

import { api } from "@/lib/api";
import { useAuth } from "@/lib/auth";
import { fonts } from "@/lib/theme";

// The one colour in the app: a red heart
export const HEART_RED = "#E0245E";

// Round heart button with the like count. Signed out → goes to sign in.
export function LikeButton({ bookId }: { bookId: string }) {
  const { user } = useAuth();
  const [liked, setLiked] = useState(false);
  const [count, setCount] = useState(0);
  const [pop] = useState(() => new Animated.Value(1));

  useEffect(() => {
    let alive = true;
    api
      .likeState(bookId)
      .then((s) => alive && (setLiked(s.liked), setCount(s.likeCount)))
      .catch(() => {});
    return () => {
      alive = false;
    };
  }, [bookId, user]);

  const toggle = async () => {
    if (!user) return router.push("/login");
    const next = !liked;
    // update at once, undo if the request fails
    setLiked(next);
    setCount((c) => c + (next ? 1 : -1));
    if (next) {
      Animated.sequence([
        Animated.spring(pop, { toValue: 1.3, useNativeDriver: Platform.OS !== "web", speed: 50 }),
        Animated.spring(pop, { toValue: 1, useNativeDriver: Platform.OS !== "web", speed: 30 }),
      ]).start();
    }
    try {
      const s = next ? await api.like(bookId) : await api.unlike(bookId);
      setLiked(s.liked);
      setCount(s.likeCount);
    } catch {
      setLiked(!next);
      setCount((c) => c + (next ? -1 : 1));
    }
  };

  return (
    <Pressable onPress={toggle} style={styles.button} accessibilityLabel={liked ? "Unlike" : "Like"} accessibilityState={{ selected: liked }}>
      <Animated.View style={{ transform: [{ scale: pop }] }}>
        <Ionicons name={liked ? "heart" : "heart-outline"} size={22} color={liked ? HEART_RED : "#000"} />
      </Animated.View>
      {count > 0 ? <Text style={styles.count}>{count}</Text> : null}
    </Pressable>
  );
}

const styles = StyleSheet.create({
  button: {
    minWidth: 40,
    height: 40,
    borderRadius: 20,
    paddingHorizontal: 10,
    backgroundColor: "#FFF",
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "center",
    gap: 5,
    shadowColor: "#000",
    shadowOpacity: 0.12,
    shadowRadius: 6,
    shadowOffset: { width: 0, height: 2 },
  },
  count: { fontFamily: fonts.semibold, fontSize: 13, color: "#000" },
});
