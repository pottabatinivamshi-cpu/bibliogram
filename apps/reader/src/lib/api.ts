import { API_URL } from "@/lib/api-url";
import { isWeb, sessionHeaders } from "@/lib/authClient";

export { API_URL };

// ── Catalog ──────────────────────────────────────────

export type BookCard = {
  id: string;
  title: string;
  authors: string[];
  genres: string[];
  coverUrl: string | null;
};

export type Shelf = { genre: string; count: number; books: BookCard[] };

export type BookDetails = BookCard & {
  description: string | null;
  subjects: string[];
  language: string;
  publicationYear: number | null;
  chapterCount: number | null;
  wordCount: number | null;
  textReady: boolean;
};

export type SimilarBook = BookCard & { similarity: number };

export type Recommendation = BookCard & { score: number; reasons: string[] };

// ── Summaries ────────────────────────────────────────

export type SummaryType = "gist" | "blurb" | "chapter" | "page";

export type SummarySection = { heading: string; paragraphs: string[]; mode?: string };

export type Summary = {
  book_id: string;
  summary_type: SummaryType;
  title: string;
  genre: string;
  model: string;
  spoiler_free_up_to: number | null;
  summary: string;
  sections: SummarySection[];
  refined_summary?: string | null; // the same summary polished into prose by Groq (Markdown)
  detailed?: boolean; // written by the local Qwen model in the background (prewrite.py); otherwise a quick summary
  refined_model?: string | null;
};

export type SummaryJob = {
  jobId: string | null;
  step?: "polishing";
  status: "queued" | "running" | "done" | "failed";
  cached?: boolean;
  error?: string;
  result?: Summary;
};

// ── Reader (translation service, through the gateway) ─

// Translation-service book (the reader's own id, from POST /books/:id/reader)
export type BookSummary = {
  _id: string;
  title: string;
  author: string;
  originalLanguage: string;
  sourceType?: "pdf" | "txt";
  tocSource?: string | null;
};

export type Chapter = {
  chapterNumber: number | null;
  chapterTitle: string | null;
  firstChunk: number;
  chunkCount: number;
};

export type Toc = {
  bookId: string;
  title: string;
  author: string;
  originalLanguage: string;
  totalChunks: number;
  chapters: Chapter[];
};

export type PageChunk = {
  chunkIndex: number;
  chapterNumber: number | null;
  chapterTitle: string | null;
  text: string;
  translated: boolean;
};

export type Page = {
  language: string;
  from: number;
  totalChunks: number;
  chunksFailed: number;
  chunks: PageChunk[];
};

export type Language = { code: string; name: string };

// ── Users ────────────────────────────────────────────

export type Role = "reader" | "author";

export type User = {
  id: string;
  username: string;
  displayName: string;
  role: Role;
  bio: string;
  favouriteGenres: string[];
  createdAt: string;
  avatarPath: string | null; // profile picture, relative to API_URL; null → initials
};

export type UserStats = {
  booksStarted: number;
  booksFinished: number;
  likes: number;
  chaptersRead: number;
  followers: number;
  following: number;
};

export type Profile = { user: User; stats: UserStats; isFollowing?: boolean };

// Only on GET /me (the signed-in person's own account)
export type Account = { email: string | null; emailVerified: boolean; needsEmail: boolean };
export type Me = Profile & { account: Account };

// A person in a list (search, followers, following)
export type Person = User & { followers: number; isFollowing: boolean; isMe: boolean };

// ── Community ────────────────────────────────────────

export type CommunityPost = {
  kind: "post";
  postType: "post" | "review";
  rating: number | null; // 1-5 stars on a review
  id: string;
  user: User;
  text: string;
  book: BookCard | null;
  createdAt: string;
  likeCount: number;
  liked: boolean;
  commentCount: number;
};

// Community shows written posts and book reviews only (reading activity stays on profiles)
export type CommunityItem = CommunityPost;

export type Comment = { id: string; user: User; text: string; createdAt: string };

// ── Messages ─────────────────────────────────────────

export type Message = { id: string; conversationId: string; senderId: string; text: string; createdAt: string };

export type Conversation = {
  id: string;
  user: User;
  lastMessage: { text: string; senderId: string; createdAt: string } | null;
  unread: number;
  updatedAt?: string;
};

export type FeedPost = {
  id: string;
  type: "started" | "chapters" | "finished" | "liked";
  createdAt: string;
  book: BookCard;
  chapter: number | null;
  chapterTitle: string | null;
  chapters: { number: number; title: string }[];
  progress: { chaptersRead: number; totalChapters: number } | null;
};

export type ReadingItem = {
  book: BookCard;
  totalChapters: number;
  chaptersRead: number[];
  chapterTitles: Record<string, string>;
  currentChapter: number;
  currentChapterTitle: string;
  startedAt: string;
  updatedAt: string;
  finishedAt: string | null;
};

export type LikedItem = { book: BookCard; likedAt: string };

// Absolute address of a profile picture from User.avatarPath
export const avatarUrl = (path: string | null | undefined) => (path ? `${API_URL}${path}` : null);

async function request<T>(path: string, init?: RequestInit): Promise<T> {
  // signed in with the session cookie: sent by the browser on the web, added by hand on a phone
  const res = await fetch(`${API_URL}${path}`, {
    ...init,
    credentials: isWeb ? "include" : "omit",
    headers: {
      "Content-Type": "application/json",
      ...(await sessionHeaders()),
      ...(init?.headers ?? {}),
    },
  });
  const body = await res.json().catch(() => ({}));
  if (!res.ok) {
    const detail = body.error ?? body.detail;
    throw new Error(typeof detail === "string" ? detail : `Request failed (${res.status})`);
  }
  return body as T;
}

const post = <T,>(path: string, body: unknown) => request<T>(path, { method: "POST", body: JSON.stringify(body) });
const genreQuery = (genre?: string | null) => (genre ? `?genre=${encodeURIComponent(genre)}` : "");

export const api = {
  // catalog
  shelves: () => request<{ total: number; shelves: Shelf[] }>("/shelves"),
  welcomeCovers: () => request<{ title: string; author: string; coverUrl: string }[]>("/welcome-covers"),
  book: (id: string) => request<BookDetails>(`/books/${id}`),
  search: (q: string, genre?: string | null) =>
    request<{ results: BookCard[] }>(`/search?q=${encodeURIComponent(q)}${genre ? `&genre=${encodeURIComponent(genre)}` : ""}`),

  // users
  me: () => request<Me>("/me"),
  passwordCheck: (body: { password: string; username?: string; email?: string; name?: string }) =>
    post<{ score: number; problem: string | null }>("/password-check", body),
  updateMe: (patch: Partial<Pick<User, "displayName" | "bio" | "role" | "favouriteGenres">>) =>
    request<{ user: User }>("/me", { method: "PATCH", body: JSON.stringify(patch) }),
  profile: (username: string) => request<Profile>(`/users/${username}`),
  setAvatar: (base64: string) => request<{ user: User }>("/me/avatar", { method: "PUT", body: JSON.stringify({ data: base64 }) }),
  removeAvatar: () => request<{ user: User }>("/me/avatar", { method: "DELETE" }),
  feed: (username: string, genre?: string | null) => request<FeedPost[]>(`/users/${username}/feed${genreQuery(genre)}`),
  reading: (username: string, genre?: string | null) => request<ReadingItem[]>(`/users/${username}/reading${genreQuery(genre)}`),
  likes: (username: string, genre?: string | null) => request<LikedItem[]>(`/users/${username}/likes${genreQuery(genre)}`),

  // likes + reading progress (signed in)
  likeState: (bookId: string) => request<{ likeCount: number; liked: boolean }>(`/books/${bookId}/likes`),
  like: (bookId: string) => post<{ liked: boolean; likeCount: number }>(`/books/${bookId}/like`, {}),
  unlike: (bookId: string) => request<{ liked: boolean; likeCount: number }>(`/books/${bookId}/like`, { method: "DELETE" }),
  progress: (body: { bookId: string; chapter: number; chapterTitle: string; totalChapters: number; completed: boolean }) =>
    post<{ chaptersRead: number; totalChapters: number; finished: boolean }>("/me/progress", body),
  myRecommendations: (n = 12) => request<{ recommendations: Recommendation[] }>(`/me/recommendations?n=${n}`),

  // people
  people: (q: string) => request<{ results: Person[] }>(`/people?q=${encodeURIComponent(q)}`),
  follow: (username: string) => post<{ isFollowing: boolean; followers: number }>(`/users/${username}/follow`, {}),
  unfollow: (username: string) =>
    request<{ isFollowing: boolean; followers: number }>(`/users/${username}/follow`, { method: "DELETE" }),
  followers: (username: string) => request<Person[]>(`/users/${username}/followers`),
  following: (username: string) => request<Person[]>(`/users/${username}/following`),

  // community
  community: (scope: "following" | "everyone", before?: string | null) =>
    request<{ items: CommunityItem[]; next: string | null }>(
      `/community?scope=${scope}${before ? `&before=${encodeURIComponent(before)}` : ""}`
    ),
  userPosts: (username: string) => request<CommunityPost[]>(`/users/${username}/posts`),
  createPost: (text: string, bookId?: string | null, rating?: number | null) =>
    post<CommunityPost>("/posts", rating ? { type: "review", text, bookId, rating } : { text, bookId: bookId || null }),
  deletePost: (id: string) => request<{ deleted: boolean }>(`/posts/${id}`, { method: "DELETE" }),
  postDetail: (id: string) => request<{ post: CommunityPost; comments: Comment[] }>(`/posts/${id}`),
  likePost: (id: string) => post<{ likeCount: number; liked: boolean }>(`/posts/${id}/like`, {}),
  unlikePost: (id: string) => request<{ likeCount: number; liked: boolean }>(`/posts/${id}/like`, { method: "DELETE" }),
  comment: (id: string, text: string) => post<Comment>(`/posts/${id}/comments`, { text }),

  // messages
  conversations: () => request<Conversation[]>("/conversations"),
  openConversation: (username: string) => post<Conversation>("/conversations", { username }),
  messages: (id: string, before?: string | null) =>
    request<{ user: User | null; messages: Message[]; more: boolean }>(
      `/conversations/${id}/messages${before ? `?before=${encodeURIComponent(before)}` : ""}`
    ),
  sendMessage: (id: string, text: string) => post<Message>(`/conversations/${id}/messages`, { text }),
  markRead: (id: string) => post<{ read: boolean }>(`/conversations/${id}/read`, {}),
  unsendMessage: (id: string, messageId: string) =>
    request<{ deleted: boolean }>(`/conversations/${id}/messages/${messageId}`, { method: "DELETE" }),
  unread: () => request<{ unread: number }>("/messages/unread"),
  similar: (id: string, n = 8) => request<SimilarBook[]>(`/books/${id}/similar?n=${n}`),
  recommend: (read: Record<string, number>, favouriteGenres: string[] = [], n = 12) =>
    post<{ recommendations: Recommendation[] }>("/recommend", { read, favouriteGenres, n }),

  // summaries
  startSummary: (id: string, type: SummaryType, upTo: number | null) =>
    post<SummaryJob>(`/books/${id}/summaries/jobs`, { type, upTo }),
  summaryJob: (jobId: string) => request<SummaryJob>(`/summary-jobs/${jobId}`),

  // reader: first call prepares the book in the translation service (≈20 s the first time)
  prepareReader: (id: string) => post<{ readerId: string; title: string }>(`/books/${id}/reader`, {}),
  toc: (readerId: string) => request<Toc>(`/translation/books/${readerId}/toc`),
  languages: () => request<{ languages: Language[] }>("/translation/languages"),
  page: (readerId: string, from: number, count: number, lang?: string | null) =>
    request<Page>(
      `/translation/books/${readerId}/page?from=${from}&count=${count}${lang ? `&lang=${encodeURIComponent(lang)}` : ""}`
    ),
};
