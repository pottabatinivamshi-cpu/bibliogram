import { useState } from "react";
import { Pressable, StyleSheet, Text, View } from "react-native";
import { router } from "expo-router";
import { Feather, Ionicons } from "@expo/vector-icons";

import { api, type BookCard, type CommunityPost } from "@/lib/api";
import { useAuth } from "@/lib/auth";
import { BookCover } from "@/components/BookCover";
import { HEART_RED } from "@/components/LikeButton";
import { Avatar, openProfile } from "@/components/People";
import { useConfirm } from "@/components/ConfirmDialog";
import { genreColor } from "@/lib/genreColors";
import { timeAgo } from "@/lib/format";
import { fonts, serif } from "@/lib/theme";

const openBook = (id: string) => router.push({ pathname: "/book/[id]", params: { id } });
const openPost = (id: string) => router.push({ pathname: "/post/[id]", params: { id } });

// The book attached to a post, tinted in its genre colour
export function BookStrip({ book, size = 52 }: { book: BookCard; size?: number }) {
  return (
    <Pressable onPress={() => openBook(book.id)} style={[styles.book, { backgroundColor: genreColor(book.genres).soft }]}>
      <BookCover title={book.title} author={book.authors[0]} coverUrl={book.coverUrl} width={size} />
      <View style={{ flex: 1 }}>
        <Text style={styles.bookTitle} numberOfLines={2}>
          {book.title}
        </Text>
        <Text style={styles.bookAuthor} numberOfLines={1}>
          {book.authors.join(", ")}
        </Text>
      </View>
      <Feather name="chevron-right" size={18} color="#000" />
    </Pressable>
  );
}

// A written post: author, text, optional book, heart + comments
export function PostCard({
  post,
  onDeleted,
  detail,
}: {
  post: CommunityPost;
  onDeleted?: (id: string) => void;
  detail?: boolean; // on the post's own page: no "view comments" link
}) {
  const { user } = useAuth();
  const [liked, setLiked] = useState(post.liked);
  const [likes, setLikes] = useState(post.likeCount);
  const mine = user?.id === post.user.id;
  const [confirmDialog, confirm] = useConfirm();

  const toggleLike = async () => {
    if (!user) return router.push("/login");
    const next = !liked;
    setLiked(next);
    setLikes((n) => n + (next ? 1 : -1));
    try {
      const r = next ? await api.likePost(post.id) : await api.unlikePost(post.id);
      setLiked(r.liked);
      setLikes(r.likeCount);
    } catch {
      setLiked(!next);
      setLikes((n) => n + (next ? -1 : 1));
    }
  };

  const remove = async () => {
    const extras = [
      likes ? `${likes} ${likes === 1 ? "like" : "likes"}` : null,
      post.commentCount ? `${post.commentCount} ${post.commentCount === 1 ? "comment" : "comments"}` : null,
    ].filter(Boolean);
    const ok = await confirm({
      title: "Delete this post?",
      message: `It will be removed from Community and your profile${extras.length ? `, with its ${extras.join(" and ")}` : ""}. This can't be undone.`,
      confirmLabel: "Delete",
      destructive: true,
    });
    if (!ok) return;
    try {
      await api.deletePost(post.id);
      onDeleted?.(post.id);
    } catch {
      // stays
    }
  };

  return (
    <View style={styles.card}>
      {confirmDialog}
      <View style={styles.header}>
        <Pressable onPress={() => openProfile(post.user.username)} style={styles.who}>
          <Avatar name={post.user.displayName} path={post.user.avatarPath} size={38} />
          <View style={{ flex: 1 }}>
            <Text style={styles.name} numberOfLines={1}>
              {post.user.displayName}
              {post.user.role === "author" ? <Text style={styles.authorTag}>  · Author</Text> : null}
            </Text>
            <Text style={styles.meta}>
              @{post.user.username} · {timeAgo(post.createdAt)}
              {post.postType === "review" ? " · reviewed" : ""}
            </Text>
          </View>
        </Pressable>
        {mine ? (
          <Pressable onPress={remove} hitSlop={8} accessibilityLabel="Delete post">
            <Feather name="trash-2" size={17} color="#8A8A8A" />
          </Pressable>
        ) : null}
      </View>

      <Pressable onPress={detail ? undefined : () => openPost(post.id)} disabled={detail}>
        {post.postType === "review" && post.rating ? (
          <View style={styles.reviewRow}>
            <Stars value={post.rating} />
            <Text style={styles.reviewLabel}>{post.rating}/5</Text>
          </View>
        ) : null}
        <Text style={styles.text}>{post.text}</Text>
      </Pressable>
      {post.book ? <BookStrip book={post.book} /> : null}

      <View style={styles.actions}>
        <Pressable onPress={toggleLike} style={styles.action} accessibilityLabel={liked ? "Unlike post" : "Like post"}>
          <Ionicons name={liked ? "heart" : "heart-outline"} size={21} color={liked ? HEART_RED : "#000"} />
          <Text style={styles.actionText}>{likes}</Text>
        </Pressable>
        <Pressable onPress={detail ? undefined : () => openPost(post.id)} style={styles.action} accessibilityLabel="Comments">
          <Feather name="message-circle" size={19} color="#000" />
          <Text style={styles.actionText}>{post.commentCount}</Text>
        </Pressable>
      </View>
    </View>
  );
}

// Five stars: read-only, or tappable when onChange is given
export function Stars({ value, onChange, size = 16 }: { value: number; onChange?: (n: number) => void; size?: number }) {
  return (
    <View style={styles.stars} accessibilityLabel={`${value} out of 5 stars`}>
      {[1, 2, 3, 4, 5].map((n) => {
        const star = <Ionicons name={n <= value ? "star" : "star-outline"} size={size} color="#000" />;
        return onChange ? (
          <Pressable key={n} onPress={() => onChange(n)} hitSlop={4} accessibilityLabel={`${n} star${n === 1 ? "" : "s"}`}>
            {star}
          </Pressable>
        ) : (
          <View key={n}>{star}</View>
        );
      })}
    </View>
  );
}

const styles = StyleSheet.create({
  stars: { flexDirection: "row", gap: 2 },
  reviewRow: { flexDirection: "row", alignItems: "center", gap: 8, marginBottom: 6 },
  reviewLabel: { fontFamily: fonts.semibold, fontSize: 12, color: "#000" },
  card: { backgroundColor: "#FFF", borderRadius: 18, borderWidth: 1, borderColor: "#E8E8E6", padding: 14, gap: 10, marginBottom: 12 },
  header: { flexDirection: "row", alignItems: "center", gap: 10 },
  who: { flexDirection: "row", alignItems: "center", gap: 10, flex: 1 },
  name: { fontFamily: serif.bold, fontSize: 15, color: "#000" },
  authorTag: { fontFamily: fonts.medium, fontSize: 11, color: "#6B6B6B" },
  meta: { fontFamily: fonts.regular, fontSize: 11, color: "#8A8A8A" },
  text: { fontFamily: fonts.regular, fontSize: 15, lineHeight: 22, color: "#000" },
  book: { flexDirection: "row", alignItems: "center", gap: 12, borderRadius: 14, padding: 10 },
  bookTitle: { fontFamily: serif.bold, fontSize: 14, lineHeight: 18, color: "#000" },
  bookAuthor: { fontFamily: fonts.regular, fontSize: 12, color: "#4A4A4A", marginTop: 2 },
  actions: { flexDirection: "row", gap: 20, paddingTop: 2 },
  action: { flexDirection: "row", alignItems: "center", gap: 6 },
  actionText: { fontFamily: fonts.semibold, fontSize: 13, color: "#000" },
});
