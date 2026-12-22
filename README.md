# Bibliogram

A reader app for public-domain books with translation, summaries and recommendations.

## Product walkthrough

![Animated Bibliogram walkthrough: find Dracula, switch the reader to Hindi, generate a summary, and browse Community and Messages](docs/assets/bibliogram-walkthrough.webp)

[Download the original 28-second video with audio (MP4)](https://raw.githubusercontent.com/pottabatinivamshi-cpu/bibliogram/main/docs/assets/Bibliogram-Flow-Covers.mp4) · [View the still preview](docs/assets/bibliogram-demo-cover.webp)

The animation shows a sample flow: find *Dracula*, read it in English or Hindi, request a spoiler-free summary, and explore Community and Messages. It is a product walkthrough, not a live deployment.

## Architecture

[![Bibliogram system architecture and data flow — reader app, API gateway, translation, summary and recommendation services, MongoDB databases, and book imports](docs/assets/bibliogram-architecture.webp)](docs/assets/bibliogram-architecture.webp)

*Select the diagram to view it at full resolution. The illustration represents an earlier architecture snapshot; consult [Accounts and security](#accounts-and-security) for the current Better Auth implementation and the service documentation below for current runtime requirements.*

```
apps/
  reader/                Expo (React Native) app: web now, Android/iOS later. Talks only to the gateway.
services/
  gateway/               Node.js  :4000  the one API the app uses: catalog + forwards to the services below
  translation/           Node.js  :5000  translation API (PDF + .txt books, page-by-page translation)
  summary/               Python   :8001  booksum: spoiler-free, genre-aware book summaries (FastAPI wrapper in app/)
  recommendation/        Python   :8002  adaptive hybrid recommender (FastAPI wrapper in app/, research in notebooks/)
data/
  seed/                  bibliogram_books_100.json: the book catalog
  scripts/               01 import → 02 Open Library covers/ISBNs → 03 download + clean texts
                         04 welcome-screen covers (decorative fantasy covers → seed/welcome_covers.json)
                         05 pick recent Gutenberg releases (clean, story books, by genre → seed/bibliogram_books_new.json)
docs/                    architecture, screenshots
```

## Databases

Three MongoDB servers in production. Locally all three can be the same `mongodb://127.0.0.1:27017`, with one database each.

| Server | Database | Collections | Written by |
|---|---|---|---|
| Books | `bibliogram_books` | `books` (catalog), `book_chapters` (cleaned text) | `data/scripts` |
| Translation | `bibliogram` | `books` (chunks + cached translations) | translation service |
| Summary | `bibliogram_summaries` | `summaries` | summary service, `run_txt.py` |
| Users | `bibliogram_users` | `users`, `likes`, `progress` (chapters read per book), `activity` (reading posts), `follows`, `posts`, `post_likes`, `comments`, `conversations`, `messages` | gateway |

A book's id is `gutenberg-<Project Gutenberg number>` (e.g. `gutenberg-1342`) in every service.

`books` document:

```js
{
  _id: "gutenberg-1342",
  title: "Pride and Prejudice",
  authors: [{ name: "Jane Austen", sortName: "Austen, Jane" }],
  subjects: ["Courtship -- Fiction", ...],          // from the seed's "description" (subject headings)
  description: "...",                               // Open Library's description, when it has one
  genres: ["Romance"], language: "en", publicationYear: 1813,
  source: { name: "Project Gutenberg", id: "1342", url, textUrl, textFormat },
  cover: { url: "https://covers.openlibrary.org/b/id/<id>-L.jpg", source: "openlibrary" },  // url null → placeholder
  isbns: ["0141439513", ...],                       // links the book to the recommender's training data
  openLibrary: { workKey, coverId, checkedAt, found },
  text: { status: "ready", chapterMethod, chapterCount, wordCount, parts, fetchedAt },
  createdAt, updatedAt
}
```

### Adding more books from Project Gutenberg

One command, with the book numbers (or links) from gutenberg.org:

```bash
services/summary/.venv/Scripts/python data/scripts/add_books.py 36 1661 https://www.gutenberg.org/ebooks/84
```

It checks each book against the catalog's content rules (English text only; nothing sexual or suggestive, no slurs, no magazines, volumes, plays or poetry; not already in the catalog), puts it on a genre shelf (`--genre Mystery` to choose), imports it, finds its cover, downloads and splits the text into chapters, takes it out again if it has no contents or chapters, stores its story outline and reloads the recommender. `--dry-run` only checks. Added books are recorded in `data/seed/bibliogram_books_added.json`. Summaries need no step: they are written the first time someone opens them.

To pick a batch of recent releases automatically instead:

```bash
curl -o pg_catalog.csv.gz https://www.gutenberg.org/cache/epub/feeds/pg_catalog.csv.gz
python data/scripts/05_select_new_books.py pg_catalog.csv.gz --since 2024-01-01
```

It keeps English stories that fit the nine genres and leaves out anything sexual or suggestive, ethnic slurs, magazines, single volumes, plays and poetry. Hand-checked exclusions and genre fixes live at the top of the script (`EXCLUDE`, `GENRE_FIX`); `add_books.py` uses the same rules. Read the list it writes, then import it with `node 01_import_books.js ../seed/bibliogram_books_new.json`, `node 02_enrich_openlibrary.js`, `node 02_enrich_openlibrary.js --gutenberg-covers` (Gutenberg's own covers where Open Library has none), `03_fetch_texts.py`, `06_drop_without_contents.py --delete` (drops books with no contents list or chapters, such as short stories, to match the original library), and `POST http://localhost:8002/reload` for the recommender.

**How blurbs get the whole story.** Groq writes every blurb from two inputs: the book's story outline (`books.storyOutline`, fetched from its Gutenberg page by the summary service the first time a blurb needs it, so new books need no extra step; `07_fetch_story_outlines.py` can optionally fetch them all ahead of time; with remarks about the author or the book's fame and anything after "before being rescued", "eventually", "finally"… left out so the ending is not given away) and notes from the text (the quick extract, or the detailed gist once `prewrite.py` has written it). A blurb that names someone or somewhere in neither is retried once, then rejected.

## Accounts and security

Sign-in uses [Better Auth](https://www.better-auth.com) inside the gateway (`services/gateway/auth.mjs`), with accounts in the users database (`users`, `accounts`, `sessions`, `verifications`).

- **Passwords:** hashed with scrypt. At least 10 characters, and weak ones are refused (zxcvbn score below 3), with a live strength meter in the app. Passwords found in data breaches are refused too, using Have I Been Pwned (only 5 characters of the password's SHA-1 leave the server).
- **Email:** new accounts must confirm their email before signing in. For a closed demo, `REQUIRE_EMAIL_VERIFICATION=false` in `services/gateway/.env` turns this off: signing up signs you in at once, no confirmation email is sent, and the email shows as "Not confirmed" on the Account screen. Set it back to `true` (and restart the gateway) to require confirmation again; anyone who never confirmed then gets a link the next time they sign in. Password reset is by an emailed link that works once, for 30 minutes, and signs out every device.
- **Attacks:** limits per IP address (5 sign-in tries a minute, 10 sign-ups an hour, ...). An account is locked for 15 minutes after 8 wrong passwords. Account requests are only accepted from the app's own web origins, and helmet sets security headers.
- **Sessions:** stored in the database, valid 7 days and renewed while the app is used. On the web the session is an httpOnly cookie, which page scripts cannot read; on phones it's kept in the encrypted keychain (expo-secure-store). People can see their signed-in devices and sign them out.
- **Emails:** sent through [Resend](https://resend.com) when `RESEND_API_KEY` is set in `services/gateway/.env`. Without a key, every email, link included, is printed in the gateway's log, which is fine for local development.
- **Accounts from before Better Auth:** `node services/gateway/scripts/migrate-accounts.mjs --apply` moves them over and backs up `users` first. Their passwords keep working and are re-hashed with scrypt on the next sign-in. The app asks them to add an email.

## First-time setup

Each service has an `.env.example`. Copy it to `.env` and fill in the connection strings (never commit `.env`).

**1. Load the books** (once, and again whenever the seed JSON changes; every script is safe to re-run)

```bash
cd data/scripts
npm install
node 01_import_books.js
node 02_enrich_openlibrary.js
cd ../..
services/summary/.venv/Scripts/python data/scripts/03_fetch_texts.py
```

**2. Python environments**

```bash
cd services/summary
python -m venv .venv
.venv/Scripts/python -m pip install -r requirements.txt
```

Add `-r requirements-llm.txt` on the machine that runs the Qwen3 writer (otherwise summaries are extractive).

```bash
cd services/recommendation
python -m venv .venv
.venv/Scripts/python -m pip install -r requirements.txt
```

The recommender also needs its trained files in `services/recommendation/artifacts/`. They are not in Git because `predicted_ratings.npy` alone is 534 MB. Copy them from the model's `models/` folder, plus `books_model.csv` and `ratings_model.csv` from its `data/` folder.

## Run

| Service | Command | URL |
|---|---|---|
| Gateway | `npm --prefix services/gateway start` (first time: `npm install` in `services/gateway`) | http://localhost:4000 |
| Translation | `npm --prefix services/translation start` | http://localhost:5000 |
| Summary | `cd services/summary && .venv/Scripts/python -m uvicorn app.main:app --port 8001` | http://localhost:8001/docs |
| Recommendation | `cd services/recommendation && .venv/Scripts/python -m uvicorn app.main:app --port 8002` | http://localhost:8002/docs |
| Reader app | `cd apps/reader && npx expo start --web` | http://localhost:8081 |

`/docs` on the Python services is an interactive API page where every endpoint can be tried.

After setup, use the [local smoke checklist](docs/local-smoke-check.md) to verify the reader and the services you changed.

### The app

| Screen | Route | Data |
|---|---|---|
| Home | `/` | Genre shelves (`GET /shelves`), best-known books first |
| Book details | `/book/:catalogId` | Cover, stats, Read, summary types, synopsis, More like this |
| Summary | `/summary/:catalogId?type=gist&upTo=5` | Starts or reuses a summary job and polls it |
| Reader | `/read/:readerId` | The translation reader. "Read book" first calls `POST /books/:id/reader`, which runs the book through the translation service's .txt pipeline once (≈20 s) |
| For You | `/for-you` | Recommendations from the books opened on this device |
| Search | `/search` | Books (title, author, subject, genre chips) or People (name or @username) |
| Sign in / Create account | `/login` | Sign in with username or email; sign up with email, username, a checked password, Reader or Author, favourite genres; then a confirmation email |
| Forgot / reset password | `/forgot-password`, `/reset-password?token=` | Reset link by email, valid 30 minutes, once; signs out every device |
| Account & security | `/account` | Email (old accounts add theirs here), change password, signed-in devices, sign out everywhere |
| My Space | `/me` | Own profile: stats, favourite-genre filter, Posts / Reading (chapter grid per book) / Liked |
| Profile | `/profile/:username` | Anyone's public space |
| Community | `/community` | Following / Everyone feed of written posts and book reviews (1-5 stars, book required); heart and comments. Reading activity stays on profiles |
| Post | `/post/:id` | One post with its comments |
| Messages | `/messages`, `/messages/:id` | Direct messages, live over socket.io: inbox, chat, typing indicator, unread badge |
| Followers / Following | `/profile/:username/connections` | Instagram-style lists with Follow buttons |

Reading progress: while signed in, the reader records the current chapter and marks a chapter read when its last page is reached. Likes: the red heart on every book.

The round button in the corner opens the menu (Home, For You, Community).

### Gateway API

| Route | What it does |
|---|---|
| `GET /shelves`, `GET /books/:id` | Catalog from the Books DB |
| `POST /books/:id/reader` | Prepares the book in the translation service → `{ readerId }` |
| `GET /translation/*` | Read-only pass-through to the translation API (toc, page, languages) |
| `GET /books/:id/summaries`, `POST /books/:id/summaries/jobs`, `GET /summary-jobs/:jobId` | Summary service |
| `GET /books/:id/similar`, `POST /recommend` | Recommendation service |
| `GET /search?q=&genre=` | Search the catalog |
| `/api/auth/*` (Better Auth), `GET /me`, `PATCH /me` | Accounts: see **Accounts and security** below |
| `PUT /me/avatar` `{data: base64}`, `DELETE /me/avatar`, `GET /users/:username/avatar` | Profile picture: the app crops it to a 400×400 JPEG; stored in the `avatars` collection; served with a versioned URL (`avatarPath` on every user) |
| `POST`/`DELETE /books/:id/like`, `GET /books/:id/likes` | Likes |
| `POST /me/progress`, `GET /me/recommendations` | Reading progress; For You from likes + reading + favourite genres |
| `GET /users/:username`, `/feed`, `/reading`, `/likes` (all take `?genre=`) | Public profile data |
| `GET /people?q=`, `POST`/`DELETE /users/:username/follow`, `GET /users/:username/followers`, `/following` | People search and following (`social.js`) |
| `GET /community?scope=following\|everyone`, `POST /posts`, `GET`/`DELETE /posts/:id`, `POST`/`DELETE /posts/:id/like`, `POST /posts/:id/comments`, `GET /users/:username/posts` | Community (`social.js`) |
| `GET /conversations`, `POST /conversations`, `GET`/`POST /conversations/:id/messages`, `DELETE /conversations/:id/messages/:messageId` (unsend, sender only), `POST /conversations/:id/read`, `GET /messages/unread` | Messages (`chat.js`) |

**Live chat (socket.io, same port as the gateway).** Connect with `io("http://localhost:4000", { auth: { token } })`. Client sends `message:send {conversationId, text}` (with an ack) and `typing {conversationId}`; the server sends `message:new`, `message:deleted`, `typing` and `conversation:read`. Each person's sockets share the room `user:<id>`, so every open tab and device gets their messages.

### Summary API

| Route | What it does |
|---|---|
| `POST /summaries/{bookId}/jobs` `{"type": "gist", "upTo": 5}` | Starts a summary (`gist`, `blurb`, `chapter`, `page`). `upTo` = spoiler-free, chapters 1..N only. Returns the saved one at once if it exists. |
| `GET /jobs/{jobId}` | `queued` → `running` → `done` (with the summary) or `failed` |
| `GET /summaries/{bookId}` | Saved summaries of a book |

**Polished summaries (Groq).** With `GROQ_API_KEY` in `services/summary/.env` (free key at console.groq.com), every summary is also rewritten into readable prose by `app/refine.py`, using `refine_summaries.py`. The cloud model sees only the summary, never the book, and a rewrite that adds names or changes headings is rejected. It is saved as `refined_summary`, and the app shows it with a Polished / Original switch. Without a key, summaries are served as they are. `DAILY_LIMIT` caps polished summaries per day.

**Blurbs** follow the same rules for every book (`BLURB_SYSTEM` in `refine_summaries.py`, and the Qwen blurb task in `run_pdf.py`): 100–150 words, a hook first, the main character and what they face, a few real moments told as a story rather than a list of events, short sentences in present tense, ending on an open question, with no spoilers, no praise and nothing that isn't in the notes. Blurbs outside about 80–175 words are rejected and the plain version is kept.

**Quick first, detailed later.** The first time someone opens a summary they get a quick one (extractive + Groq, about 10 s; the service runs with `SUMMARY_MODEL=none`). The background pre-writer then writes the same summary with the local Qwen model, polishes it with Groq, and replaces the quick one, so later readers get the detailed version (marked "Detailed summary" in the app):

```bash
cd services/summary
.venv/Scripts/python prewrite.py --dry-run                                  # the queue: named books, then summaries people opened
.venv/Scripts/python prewrite.py --books gutenberg-11,gutenberg-345         # demo books first (gist + blurb)
.venv/Scripts/python prewrite.py --loop                                     # overnight: keeps picking up new requests
```

On a 4 GB laptop GPU, Qwen3-4B (4-bit) takes about an hour per gist, so leave it running overnight. Ctrl+C stops it, and finished summaries are kept. Qwen3-1.7B is faster (~35 min) but got facts wrong in testing, so `--model auto` picks 4B.

Summarising a whole book with the local model takes minutes, so pre-generate the demo books:
`python run_txt.py <folder> --type gist` in `services/summary`, or call the jobs endpoint once per book.

### Recommendation API

| Route | What it does |
|---|---|
| `GET /similar/{bookId}` | "More like this" from the catalog |
| `POST /recommend` `{"read": {"gutenberg-1342": 5}, "favouriteGenres": ["Horror"]}` | For an app user: what they read (rating 1-5, 0 = not rated) and liked genres |
| `GET /trained/users` / `GET /trained/recommend/{userId}` | The original hybrid model on its Book-Crossing users, with the reasons for each pick |

The trained model knows Book-Crossing users and books only. For Bibliogram's catalog it blends content similarity (all-MiniLM-L6-v2, the model from notebook 05), favourite genres, and how Book-Crossing readers rated the same book (matched by ISBN). The more a user has read, the more the blend leans on content, as in notebook 11.

### Translation API

See the routes in `services/translation/server.js`: `GET /all-books`, `GET /books/:id/toc`, `GET /books/:id/page?from=0&count=2&lang=hi`, `GET /languages`.
`POST /catalog-books {catalogId, textUrl}` (called by the gateway) downloads a catalog book from gutenberg.org into `bookPDFS/` and processes it once; the book is then linked by its `catalogId`.
Put `.txt` files in `services/translation/bookPDFS/` and open `http://localhost:5000/upload-all-txts`.

### App on a phone (Expo Go)

`localhost` on a phone is the phone itself. Create `apps/reader/.env` with `EXPO_PUBLIC_API_URL=http://<your-computer's-LAN-IP>:4000`, run `npx expo start` and scan the QR code.
