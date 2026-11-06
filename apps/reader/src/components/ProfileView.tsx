import { useCallback, useEffect, useState } from "react";
import { ActivityIndicator, Modal, Pressable, ScrollView, StyleSheet, Text, TextInput, View } from "react-native";
import { router, useFocusEffect } from "expo-router";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import { Feather, Ionicons } from "@expo/vector-icons";

import { api, type CommunityPost, type FeedPost, type LikedItem, type Profile, type ReadingItem, type Role } from "@/lib/api";
import { useAuth } from "@/lib/auth";
import { BookCover } from "@/components/BookCover";
import { Chips } from "@/components/Chips";
import { FloatingNav } from "@/components/FloatingNav";
import { HEART_RED } from "@/components/LikeButton";
import { PostCard } from "@/components/CommunityCards";
import { Avatar, FollowButton, UnreadBadge } from "@/components/People";
import { pickAvatar } from "@/lib/avatarPicker";
import { useChat } from "@/lib/chat";
import { ranges, timeAgo } from "@/lib/format";
import { GENRES } from "@/lib/genres";
import { genreColor } from "@/lib/genreColors";
import { fonts, noOutline, page, serif } from "@/lib/theme";

type Tab = "posts" | "activity" | "reading" | "liked";

const TABS: { tab: Tab; icon: keyof typeof Feather.glyphMap; label: string }[] = [
  { tab: "posts", icon: "edit-3", label: "Posts" },
  { tab: "activity", icon: "grid", label: "Activity" },
  { tab: "reading", icon: "book-open", label: "Reading" },
  { tab: "liked", icon: "heart", label: "Liked" },
];

const connections = (username: string, tab: "followers" | "following") =>
  router.push({ pathname: "/profile/[username]/connections", params: { username, tab } });

const openBook = (id: string) => router.push({ pathname: "/book/[id]", params: { id } });

// A user's space: header, stats, follow / message, genre filter and four tabs. Used for "/me" and "/profile/:username".
export function ProfileView({ username }: { username: string }) {
  const insets = useSafeAreaInsets();
  const { user: me, account, ready, setUser } = useAuth();
  const { unread, socket } = useChat();
  // unread messages from the person whose profile this is, kept with their username
  const [fromThem, setFromThem] = useState<{ username: string; n: number } | null>(null);
  const unreadFromThem = fromThem?.username === username ? fromThem.n : 0;
  const own = me?.username === username;

  const [profile, setProfile] = useState<Profile | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [tab, setTab] = useState<Tab>("posts");
  const [genre, setGenre] = useState<string | null>(null);
  const [written, setWritten] = useState<CommunityPost[] | null>(null);
  const [activity, setActivity] = useState<FeedPost[] | null>(null);
  const [reading, setReading] = useState<ReadingItem[] | null>(null);
  const [liked, setLiked] = useState<LikedItem[] | null>(null);
  const [editing, setEditing] = useState(false);
  const [photoBusy, setPhotoBusy] = useState(false);
  const [photoError, setPhotoError] = useState<string | null>(null);
  // kept with the tab and attempt it belongs to, so "Try again" shows the spinner until the new answer
  const [tabError, setTabError] = useState<{ tab: Tab; attempt: number; message: string } | null>(null);
  const [attempt, setAttempt] = useState(0);

  // Reload whenever the screen is shown: reading in another screen changes everything here
  useFocusEffect(
    useCallback(() => {
      // wait for the saved sign-in, or "Following" and the own-profile buttons would be answered as signed out
      if (!ready) return;
      let alive = true;
      api
        .profile(username)
        .then((p) => alive && (setProfile(p), setError(null)))
        .catch((e) => alive && setError(e instanceof Error ? e.message : String(e)));
      const load =
        tab === "posts"
          ? api.userPosts(username).then((r) => alive && setWritten(r))
          : tab === "activity"
            ? api.feed(username, genre).then((r) => alive && setActivity(r))
            : tab === "reading"
              ? api.reading(username, genre).then((r) => alive && setReading(r))
              : api.likes(username, genre).then((r) => alive && setLiked(r));
      // a failed tab shows its error, never an endless spinner
      load.then(
        () => alive && setTabError(null),
        (e) => alive && setTabError({ tab, attempt, message: e instanceof Error ? e.message : String(e) })
      );
      return () => {
        alive = false;
      };
    }, [username, tab, genre, ready, attempt])
  );

  // Red count on "Message": refreshed when the screen shows and whenever a message arrives
  const loadFromThem = useCallback(() => {
    if (!me || me.username === username) return;
    api
      .conversations()
      .then((list) => setFromThem({ username, n: list.find((c) => c.user.username === username)?.unread ?? 0 }))
      .catch(() => {});
  }, [me, username]);
  useFocusEffect(loadFromThem);
  useEffect(() => {
    if (!socket) return;
    socket.on("message:new", loadFromThem);
    socket.on("message:deleted", loadFromThem);
    return () => {
      socket.off("message:new", loadFromThem);
      socket.off("message:deleted", loadFromThem);
    };
  }, [socket, loadFromThem]);

  if (error) {
    return (
      <View style={[styles.center, { paddingTop: insets.top }]}>
        <Text style={styles.empty}>{error}</Text>
        <FloatingNav />
      </View>
    );
  }
  if (!profile) {
    return (
      <View style={styles.center}>
        <ActivityIndicator color="#000" />
      </View>
    );
  }

  const { user, stats } = profile;
  const filterGenres = user.favouriteGenres.length ? user.favouriteGenres : GENRES;
  // written posts follow the genre filter through the book they mention
  const shownPosts = written && genre ? written.filter((p) => p.book?.genres.includes(genre)) : written;
  const current = tab === "posts" ? shownPosts : tab === "activity" ? activity : tab === "reading" ? reading : liked;

  // profile picture: pick → crop/resize on the device → upload
  const savedUser = (u: Profile["user"]) => {
    setUser(u);
    setProfile((p) => (p ? { ...p, user: u } : p));
  };
  const changePhoto = async () => {
    setPhotoError(null);
    try {
      const base64 = await pickAvatar();
      if (!base64) return;
      setPhotoBusy(true);
      savedUser((await api.setAvatar(base64)).user);
    } catch (e) {
      setPhotoError(e instanceof Error ? e.message : String(e));
    } finally {
      setPhotoBusy(false);
    }
  };
  const removePhoto = async () => {
    setPhotoBusy(true);
    try {
      savedUser((await api.removeAvatar()).user);
    } catch (e) {
      setPhotoError(e instanceof Error ? e.message : String(e));
    } finally {
      setPhotoBusy(false);
    }
  };

  const message = async () => {
    if (!me) return router.push("/login");
    const c = await api.openConversation(user.username);
    router.push({ pathname: "/messages/[id]", params: { id: c.id } });
  };

  return (
    <View style={styles.screen}>
      <ScrollView contentContainerStyle={[styles.content, { paddingTop: insets.top + 16, paddingBottom: insets.bottom + 120 }]}>
        {/* ── Header ── */}
        <View style={styles.topRow}>
          <Text style={styles.handle}>@{user.username}</Text>
          {own ? (
            <Pressable onPress={() => router.push("/account")} hitSlop={8} accessibilityLabel="Account and security">
              <Feather name="settings" size={20} color="#000" />
            </Pressable>
          ) : null}
        </View>

        {own && account?.needsEmail ? (
          <Pressable onPress={() => router.push("/account")} style={styles.emailBanner} accessibilityRole="button">
            <Feather name="shield" size={18} color="#FFF" />
            <View style={{ flex: 1 }}>
              <Text style={styles.emailBannerTitle}>Add your email</Text>
              <Text style={styles.emailBannerText}>So you can reset your password and keep your account safe.</Text>
            </View>
            <Feather name="chevron-right" size={18} color="#FFF" />
          </Pressable>
        ) : null}

        <View style={styles.header}>
          {own ? (
            // tap your own photo to change it, like Instagram
            <Pressable onPress={changePhoto} disabled={photoBusy} accessibilityLabel="Change profile picture">
              <Avatar name={user.displayName} path={user.avatarPath} size={84} />
              <View style={styles.cameraBadge}>
                {photoBusy ? <ActivityIndicator size="small" color="#FFF" /> : <Feather name="camera" size={13} color="#FFF" />}
              </View>
            </Pressable>
          ) : (
            <Avatar name={user.displayName} path={user.avatarPath} size={84} />
          )}
          <View style={styles.statsRow}>
            <Stat value={stats.booksStarted} label="Books" />
            <Stat value={stats.chaptersRead} label="Chapters" />
            <Stat value={stats.followers} label="Followers" onPress={() => connections(user.username, "followers")} />
            <Stat value={stats.following} label="Following" onPress={() => connections(user.username, "following")} />
          </View>
        </View>

        <View style={styles.nameRow}>
          <Text style={styles.name}>{user.displayName}</Text>
          <View style={[styles.badge, user.role === "author" && styles.badgeAuthor]}>
            <Feather name={user.role === "author" ? "feather" : "book-open"} size={11} color={user.role === "author" ? "#FFF" : "#000"} />
            <Text style={[styles.badgeText, user.role === "author" && { color: "#FFF" }]}>
              {user.role === "author" ? "Author" : "Reader"}
            </Text>
          </View>
        </View>
        {user.bio ? <Text style={styles.bio}>{user.bio}</Text> : null}
        {photoError ? <Text style={styles.photoError}>{photoError}</Text> : null}
        <Text style={styles.joined}>
          Joined {new Date(user.createdAt).toLocaleDateString(undefined, { month: "long", year: "numeric" })}
        </Text>

        {own ? (
          <View style={styles.actions}>
            <Pressable onPress={() => setEditing(true)} style={styles.action}>
              <Text style={styles.actionText}>Edit profile</Text>
            </Pressable>
            <Pressable onPress={() => router.push("/messages")} style={styles.action}>
              <Feather name="send" size={14} color="#000" />
              <Text style={styles.actionText}>Messages</Text>
              <UnreadBadge count={unread} />
            </Pressable>
          </View>
        ) : (
          <View style={styles.actions}>
            <FollowButton
              key={`${user.username}:${profile.isFollowing}`}
              username={user.username}
              initial={!!profile.isFollowing}
              wide
              onChange={(isFollowing, followers) =>
                setProfile((p) => (p ? { ...p, isFollowing, stats: { ...p.stats, followers } } : p))
              }
            />
            <Pressable onPress={message} style={styles.action}>
              <Feather name="send" size={14} color="#000" />
              <Text style={styles.actionText}>Message</Text>
              <UnreadBadge count={unreadFromThem} />
            </Pressable>
          </View>
        )}

        {/* ── Favourite genres = filter ── */}
        <Text style={styles.sectionLabel}>{user.favouriteGenres.length ? "Favourite genres" : "Filter by genre"}</Text>
        <Chips scroll options={filterGenres} selected={genre ? [genre] : []} onToggle={(g) => setGenre((cur) => (cur === g ? null : g))} />

        {/* ── Tabs ── */}
        <View style={styles.tabs}>
          {TABS.map((t) => {
            const on = t.tab === tab;
            return (
              <Pressable key={t.tab} onPress={() => setTab(t.tab)} style={[styles.tab, on && styles.tabOn]} accessibilityLabel={t.label}>
                <Feather name={t.icon} size={18} color={on ? "#000" : "#9A9A9A"} />
                <Text style={[styles.tabText, on && { color: "#000" }]}>{t.label}</Text>
              </Pressable>
            );
          })}
        </View>

        {current === null && tabError?.tab === tab && tabError.attempt === attempt ? (
          <View style={styles.tabErrorBox}>
            <Text style={styles.empty}>{"Couldn't load this tab."}</Text>
            <Text style={styles.tabErrorText}>{tabError.message}</Text>
            <Pressable onPress={() => setAttempt((a) => a + 1)} style={styles.retry}>
              <Text style={styles.retryText}>Try again</Text>
            </Pressable>
          </View>
        ) : current === null ? (
          <ActivityIndicator color="#000" style={{ marginTop: 30 }} />
        ) : current.length === 0 ? (
          <Text style={styles.empty}>
            {genre
              ? `Nothing in ${genre} yet.`
              : tab === "liked"
                ? "No liked books yet. Tap the heart on a book."
                : tab === "posts"
                  ? own
                    ? "No posts yet. Share a thought in Community."
                    : "No posts yet."
                  : own
                  ? "Open a book and start reading. Every chapter you finish shows up here."
                  : "Nothing here yet."}
          </Text>
        ) : tab === "posts" ? (
          <View style={{ marginTop: 14 }}>
            {shownPosts!.map((p) => (
              <PostCard key={p.id} post={p} onDeleted={(id) => setWritten((cur) => (cur ?? []).filter((x) => x.id !== id))} />
            ))}
          </View>
        ) : tab === "activity" ? (
          activity!.map((p) => <ActivityPost key={p.id} post={p} name={user.displayName} path={user.avatarPath} />)
        ) : tab === "reading" ? (
          reading!.map((r) => <ReadingCard key={r.book.id} item={r} />)
        ) : (
          <View style={styles.likedGrid}>
            {liked!.map((l) => (
              <Pressable key={l.book.id} onPress={() => openBook(l.book.id)} style={styles.likedItem}>
                <BookCover title={l.book.title} author={l.book.authors[0]} coverUrl={l.book.coverUrl} width={100} />
                <View style={styles.likedHeart}>
                  <Ionicons name="heart" size={14} color={HEART_RED} />
                </View>
                <Text style={styles.likedTitle} numberOfLines={2}>
                  {l.book.title}
                </Text>
              </Pressable>
            ))}
          </View>
        )}
      </ScrollView>

      {own ? (
        <EditProfile
          visible={editing}
          onClose={() => setEditing(false)}
          onSaved={savedUser}
          initial={{ displayName: user.displayName, bio: user.bio, role: user.role, favouriteGenres: user.favouriteGenres }}
          photo={{ name: user.displayName, path: user.avatarPath, busy: photoBusy, change: changePhoto, remove: removePhoto }}
        />
      ) : null}
      <FloatingNav />
    </View>
  );
}

function Stat({ value, label, onPress }: { value: number; label: string; onPress?: () => void }) {
  return (
    <Pressable onPress={onPress} disabled={!onPress} style={styles.stat} accessibilityLabel={`${value} ${label}`}>
      <Text style={styles.statValue}>{value}</Text>
      <Text style={styles.statLabel}>{label}</Text>
    </Pressable>
  );
}

// ── A post: what the user did, with the book underneath ──

function ActivityPost({ post, name, path }: { post: FeedPost; name: string; path: string | null }) {
  const { book } = post;
  const nums = post.chapters.map((c) => c.number);
  const action =
    post.type === "started"
      ? "started reading"
      : post.type === "finished"
        ? "finished reading"
        : post.type === "liked"
          ? "liked"
          : `read ${nums.length === 1 ? "chapter" : "chapters"} ${ranges(nums)} of`;
  const icon: keyof typeof Feather.glyphMap =
    post.type === "started" ? "bookmark" : post.type === "finished" ? "award" : post.type === "liked" ? "heart" : "check-circle";

  return (
    <View style={styles.post}>
      <View style={styles.postHeader}>
        <Avatar name={name} path={path} size={36} />
        <View style={{ flex: 1 }}>
          <Text style={styles.postLine}>
            <Text style={styles.postName}>{name}</Text> {action}
          </Text>
          <Text style={styles.postTime}>{timeAgo(post.createdAt)}</Text>
        </View>
        {post.type === "liked" ? (
          <Ionicons name="heart" size={18} color={HEART_RED} />
        ) : (
          <Feather name={icon} size={17} color="#000" />
        )}
      </View>

      <Pressable onPress={() => openBook(book.id)} style={[styles.postBody, { backgroundColor: genreColor(book.genres).soft }]}>
        <BookCover title={book.title} author={book.authors[0]} coverUrl={book.coverUrl} width={72} />
        <View style={{ flex: 1, gap: 4 }}>
          <Text style={styles.postBook} numberOfLines={2}>
            {book.title}
          </Text>
          <Text style={styles.postAuthor}>{book.authors.join(", ")}</Text>
          {post.type === "chapters" ? (
            <Text style={styles.postChapters} numberOfLines={3}>
              {post.chapters.map((c) => c.title).join(" · ")}
            </Text>
          ) : post.type === "started" && post.chapterTitle ? (
            <Text style={styles.postChapters} numberOfLines={2}>
              Opened at {post.chapterTitle}
            </Text>
          ) : null}
          {post.progress && post.type !== "liked" ? (
            <ChapterBar read={post.progress.chaptersRead} total={post.progress.totalChapters} />
          ) : null}
        </View>
      </Pressable>

      {book.genres.length ? (
        <Text style={styles.postTags}>{book.genres.map((g) => `#${g.replace(/\s+/g, "")}`).join("  ")}</Text>
      ) : null}
    </View>
  );
}

function ChapterBar({ read, total }: { read: number; total: number }) {
  const pct = total ? Math.round((read / total) * 100) : 0;
  return (
    <View style={{ marginTop: 4 }}>
      <View style={styles.barTrack}>
        <View style={[styles.barFill, { width: `${pct}%` }]} />
      </View>
      <Text style={styles.barText}>
        {read}/{total} chapters · {pct}%
      </Text>
    </View>
  );
}

// ── One book, divided into its chapters ──

function ReadingCard({ item }: { item: ReadingItem }) {
  const [open, setOpen] = useState(false);
  const read = new Set(item.chaptersRead);
  const pct = item.totalChapters ? Math.round((read.size / item.totalChapters) * 100) : 0;
  const small = item.totalChapters > 40;

  return (
    <View style={[styles.reading, { backgroundColor: genreColor(item.book.genres).soft, borderColor: genreColor(item.book.genres).accent }]}>
      <Pressable onPress={() => openBook(item.book.id)} style={styles.readingTop}>
        <BookCover title={item.book.title} author={item.book.authors[0]} coverUrl={item.book.coverUrl} width={56} />
        <View style={{ flex: 1, gap: 2 }}>
          <Text style={styles.postBook} numberOfLines={2}>
            {item.book.title}
          </Text>
          <Text style={styles.postAuthor}>{item.book.authors.join(", ")}</Text>
          <Text style={styles.readingState}>
            {item.finishedAt ? "Finished" : `Now: ${item.currentChapterTitle}`}
          </Text>
        </View>
        <Text style={styles.pct}>{pct}%</Text>
      </Pressable>

      <View style={styles.grid}>
        {Array.from({ length: item.totalChapters }, (_, i) => i + 1).map((n) => {
          const done = read.has(n);
          const now = n === item.currentChapter && !done;
          return (
            <View
              key={n}
              style={[small ? styles.cellSmall : styles.cell, done && styles.cellDone, now && styles.cellNow]}
              accessibilityLabel={`Chapter ${n}${done ? ", read" : now ? ", reading now" : ""}`}
            >
              {small ? null : <Text style={[styles.cellText, done && { color: "#FFF" }]}>{n}</Text>}
            </View>
          );
        })}
      </View>

      {item.chaptersRead.length ? (
        <Pressable onPress={() => setOpen((o) => !o)} hitSlop={6}>
          <Text style={styles.more}>{open ? "Hide chapters read" : `Show ${item.chaptersRead.length} chapters read`}</Text>
        </Pressable>
      ) : null}
      {open
        ? item.chaptersRead.map((n) => (
            <Text key={n} style={styles.chapterLine}>
              ✓ {item.chapterTitles[n] || `Chapter ${n}`}
            </Text>
          ))
        : null}
    </View>
  );
}

// ── Edit profile sheet ──

function EditProfile(props: {
  visible: boolean;
  onClose: () => void;
  onSaved: (u: Profile["user"]) => void;
  initial: { displayName: string; bio: string; role: Role; favouriteGenres: string[] };
  photo: { name: string; path: string | null; busy: boolean; change: () => void; remove: () => void };
}) {
  const insets = useSafeAreaInsets();
  const [form, setForm] = useState(props.initial);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const save = async () => {
    setBusy(true);
    setError(null);
    try {
      const { user } = await api.updateMe(form);
      props.onSaved(user);
      props.onClose();
    } catch (e) {
      setError(e instanceof Error ? e.message : String(e));
    } finally {
      setBusy(false);
    }
  };

  return (
    <Modal visible={props.visible} transparent animationType="slide" onRequestClose={props.onClose} onShow={() => setForm(props.initial)}>
      <Pressable style={styles.backdrop} onPress={props.onClose} />
      <View style={[styles.sheet, { paddingBottom: insets.bottom + 20 }]}>
        <View style={styles.sheetHeader}>
          <Text style={styles.sheetTitle}>Edit profile</Text>
          <Pressable onPress={props.onClose} hitSlop={10} accessibilityLabel="Close">
            <Feather name="x" size={22} color="#000" />
          </Pressable>
        </View>
        <ScrollView contentContainerStyle={{ gap: 6 }}>
          <View style={styles.photoRow}>
            <Avatar name={props.photo.name} path={props.photo.path} size={64} />
            <View style={{ flex: 1, gap: 8 }}>
              <Pressable onPress={props.photo.change} disabled={props.photo.busy} style={styles.photoButton}>
                <Feather name="camera" size={14} color="#FFF" />
                <Text style={styles.photoButtonText}>{props.photo.busy ? "Uploading…" : props.photo.path ? "Change photo" : "Add photo"}</Text>
              </Pressable>
              {props.photo.path ? (
                <Pressable onPress={props.photo.remove} disabled={props.photo.busy} hitSlop={6}>
                  <Text style={styles.removePhoto}>Remove photo</Text>
                </Pressable>
              ) : null}
            </View>
          </View>
          <Text style={styles.fieldLabel}>Display name</Text>
          <TextInput value={form.displayName} onChangeText={(v) => setForm({ ...form, displayName: v })} style={styles.input} maxLength={40} />
          <Text style={styles.fieldLabel}>Bio</Text>
          <TextInput
            value={form.bio}
            onChangeText={(v) => setForm({ ...form, bio: v })}
            style={[styles.input, { minHeight: 70, textAlignVertical: "top" }]}
            multiline
            maxLength={200}
            placeholder="A line about you and what you read"
            placeholderTextColor="#9A9A9A"
          />
          <Text style={styles.fieldLabel}>I am a</Text>
          <Chips
            options={["Reader", "Author"]}
            selected={[form.role === "author" ? "Author" : "Reader"]}
            onToggle={(r) => setForm({ ...form, role: r === "Author" ? "author" : "reader" })}
          />
          <Text style={styles.fieldLabel}>Favourite genres</Text>
          <Chips
            options={GENRES}
            selected={form.favouriteGenres}
            onToggle={(g) =>
              setForm({
                ...form,
                favouriteGenres: form.favouriteGenres.includes(g) ? form.favouriteGenres.filter((x) => x !== g) : [...form.favouriteGenres, g],
              })
            }
          />
          {error ? <Text style={styles.empty}>{error}</Text> : null}
          <Pressable onPress={save} disabled={busy} style={[styles.save, busy && { opacity: 0.6 }]}>
            <Text style={styles.saveText}>{busy ? "Saving…" : "Save"}</Text>
          </Pressable>
        </ScrollView>
      </View>
    </Modal>
  );
}

const styles = StyleSheet.create({
  emailBanner: { flexDirection: "row", alignItems: "center", gap: 12, backgroundColor: "#000", borderRadius: 14, padding: 14, marginTop: 14 },
  emailBannerTitle: { fontFamily: fonts.semibold, fontSize: 14, color: "#FFF" },
  emailBannerText: { fontFamily: fonts.regular, fontSize: 12, color: "#CFCFCF", marginTop: 2 },
  screen: { flex: 1, backgroundColor: page, overflow: "hidden" },
  center: { flex: 1, alignItems: "center", justifyContent: "center", backgroundColor: page, padding: 24 },
  content: { paddingHorizontal: 20, maxWidth: 680, width: "100%", alignSelf: "center" },
  topRow: { flexDirection: "row", justifyContent: "space-between", alignItems: "center" },
  handle: { fontFamily: fonts.semibold, fontSize: 16, color: "#000" },
  header: { flexDirection: "row", alignItems: "center", gap: 18, marginTop: 18 },
  cameraBadge: {
    position: "absolute",
    right: 0,
    bottom: 0,
    width: 28,
    height: 28,
    borderRadius: 14,
    backgroundColor: "#000",
    borderWidth: 2,
    borderColor: page,
    alignItems: "center",
    justifyContent: "center",
  },
  photoError: { fontFamily: fonts.medium, fontSize: 12, color: "#E0245E", marginTop: 6 },
  photoRow: { flexDirection: "row", alignItems: "center", gap: 16, marginBottom: 6 },
  photoButton: {
    flexDirection: "row",
    alignItems: "center",
    alignSelf: "flex-start",
    gap: 8,
    backgroundColor: "#000",
    borderRadius: 999,
    paddingHorizontal: 16,
    paddingVertical: 8,
  },
  photoButtonText: { fontFamily: fonts.semibold, fontSize: 13, color: "#FFF" },
  removePhoto: { fontFamily: fonts.medium, fontSize: 12, color: "#E0245E" },
  statsRow: { flex: 1, flexDirection: "row", justifyContent: "space-between" },
  stat: { alignItems: "center", flex: 1 },
  statValue: { fontFamily: fonts.bold, fontSize: 18, color: "#000" },
  statLabel: { fontFamily: fonts.regular, fontSize: 11, color: "#6B6B6B" },
  nameRow: { flexDirection: "row", alignItems: "center", gap: 8, marginTop: 14, flexWrap: "wrap" },
  name: { fontFamily: serif.bold, fontSize: 22, color: "#000" },
  badge: {
    flexDirection: "row",
    alignItems: "center",
    gap: 4,
    borderWidth: 1,
    borderColor: "#000",
    borderRadius: 999,
    paddingHorizontal: 8,
    paddingVertical: 2,
  },
  badgeAuthor: { backgroundColor: "#000" },
  badgeText: { fontFamily: fonts.semibold, fontSize: 11, color: "#000" },
  bio: { fontFamily: fonts.regular, fontSize: 14, lineHeight: 20, color: "#000", marginTop: 6 },
  joined: { fontFamily: fonts.regular, fontSize: 12, color: "#8A8A8A", marginTop: 4 },
  actions: { flexDirection: "row", gap: 8, marginTop: 14 },
  action: {
    flex: 1,
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "center",
    gap: 6,
    borderWidth: 1,
    borderColor: "#000",
    borderRadius: 10,
    paddingVertical: 9,
    backgroundColor: "#FFF",
  },
  actionText: { fontFamily: fonts.semibold, fontSize: 13, color: "#000" },
  sectionLabel: { fontFamily: fonts.semibold, fontSize: 12, color: "#000", marginTop: 22, marginBottom: 8 },
  tabs: { flexDirection: "row", marginTop: 20, borderBottomWidth: StyleSheet.hairlineWidth, borderBottomColor: "#CFCFCF" },
  tab: { flex: 1, alignItems: "center", gap: 3, paddingVertical: 10, borderBottomWidth: 2, borderBottomColor: "transparent" },
  tabOn: { borderBottomColor: "#000" },
  tabText: { fontFamily: fonts.medium, fontSize: 11, color: "#9A9A9A" },
  empty: { fontFamily: serif.italic, fontSize: 15, color: "#6B6B6B", textAlign: "center", marginTop: 30, paddingHorizontal: 20 },
  tabErrorBox: { alignItems: "center", gap: 8 },
  tabErrorText: { fontFamily: fonts.regular, fontSize: 12, color: "#8A8A8A", textAlign: "center" },
  retry: { borderWidth: 1.5, borderColor: "#000", borderRadius: 999, paddingHorizontal: 18, paddingVertical: 7, marginTop: 4 },
  retryText: { fontFamily: fonts.semibold, fontSize: 13, color: "#000" },
  // post
  post: { backgroundColor: "#FFF", borderRadius: 18, padding: 14, marginTop: 14, borderWidth: 1, borderColor: "#E8E8E6" },
  postHeader: { flexDirection: "row", alignItems: "center", gap: 10 },
  postLine: { fontFamily: fonts.regular, fontSize: 13, color: "#000" },
  postName: { fontFamily: fonts.semibold },
  postTime: { fontFamily: fonts.regular, fontSize: 11, color: "#8A8A8A", marginTop: 1 },
  postBody: { flexDirection: "row", gap: 14, marginTop: 12, backgroundColor: page, borderRadius: 14, padding: 12 },
  postBook: { fontFamily: serif.bold, fontSize: 16, lineHeight: 20, color: "#000" },
  postAuthor: { fontFamily: fonts.regular, fontSize: 12, color: "#6B6B6B" },
  postChapters: { fontFamily: serif.italic, fontSize: 12, lineHeight: 17, color: "#000" },
  postTags: { fontFamily: fonts.medium, fontSize: 12, color: "#000", marginTop: 10 },
  barTrack: { height: 6, borderRadius: 3, backgroundColor: "rgba(255,255,255,0.8)", overflow: "hidden" },
  barFill: { height: 6, backgroundColor: "#000" },
  barText: { fontFamily: fonts.medium, fontSize: 11, color: "#000", marginTop: 4 },
  // reading
  reading: { backgroundColor: "#FFF", borderRadius: 18, padding: 14, marginTop: 14, borderWidth: 1, borderColor: "#E8E8E6", gap: 12 },
  readingTop: { flexDirection: "row", gap: 12, alignItems: "center" },
  readingState: { fontFamily: fonts.medium, fontSize: 12, color: "#000", marginTop: 2 },
  pct: { fontFamily: fonts.bold, fontSize: 18, color: "#000" },
  grid: { flexDirection: "row", flexWrap: "wrap", gap: 5 },
  cell: {
    width: 26,
    height: 26,
    borderRadius: 6,
    borderWidth: 1,
    borderColor: "rgba(0,0,0,0.12)",
    backgroundColor: "rgba(255,255,255,0.75)",
    alignItems: "center",
    justifyContent: "center",
  },
  cellSmall: { width: 12, height: 12, borderRadius: 3, borderWidth: 1, borderColor: "rgba(0,0,0,0.12)", backgroundColor: "rgba(255,255,255,0.75)" },
  cellDone: { backgroundColor: "#000", borderColor: "#000" },
  cellNow: { borderColor: "#000", borderWidth: 2 },
  cellText: { fontFamily: fonts.medium, fontSize: 10, color: "#000" },
  more: { fontFamily: fonts.semibold, fontSize: 12, color: "#000", textDecorationLine: "underline" },
  chapterLine: { fontFamily: serif.regular, fontSize: 13, color: "#000" },
  // liked
  likedGrid: { flexDirection: "row", flexWrap: "wrap", gap: 14, marginTop: 16 },
  likedItem: { width: 100 },
  likedHeart: {
    position: "absolute",
    top: 6,
    right: 6,
    width: 24,
    height: 24,
    borderRadius: 12,
    backgroundColor: "#FFF",
    alignItems: "center",
    justifyContent: "center",
  },
  likedTitle: { fontFamily: serif.bold, fontSize: 12, lineHeight: 15, color: "#000", marginTop: 6 },
  // edit sheet
  backdrop: { flex: 1, backgroundColor: "rgba(0,0,0,0.35)" },
  sheet: {
    backgroundColor: "#FFF",
    borderTopLeftRadius: 24,
    borderTopRightRadius: 24,
    padding: 20,
    maxHeight: "85%",
    width: "100%",
    maxWidth: 680,
    alignSelf: "center",
  },
  sheetHeader: { flexDirection: "row", justifyContent: "space-between", alignItems: "center", marginBottom: 8 },
  sheetTitle: { fontFamily: serif.bold, fontSize: 22, color: "#000" },
  fieldLabel: { fontFamily: fonts.semibold, fontSize: 12, color: "#000", marginTop: 10 },
  input: {
    fontFamily: fonts.regular,
    fontSize: 15,
    color: "#000",
    borderWidth: 1,
    borderColor: "#DADADA",
    borderRadius: 12,
    paddingHorizontal: 12,
    paddingVertical: 10,
    ...noOutline,
  },
  save: { marginTop: 18, height: 50, borderRadius: 14, backgroundColor: "#000", alignItems: "center", justifyContent: "center" },
  saveText: { fontFamily: fonts.semibold, fontSize: 15, color: "#FFF" },
});
