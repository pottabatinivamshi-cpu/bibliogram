"""Draws docs/architecture/bibliogram-architecture.svg (+ .html wrapper for rendering to PNG).

Run:  python docs/architecture/make_architecture.py
"""
from pathlib import Path
from html import escape

W, H = 2200, 1560
OUT = Path(__file__).parent

# palette: black & white app, one colour per layer
INK, PAPER, MUTED = "#111111", "#FAF8F4", "#6B6B6B"
CLIENT, CLIENT_BG = "#111111", "#FFFFFF"
GATE, GATE_BG = "#4338CA", "#EEF0FF"
TRANS, TRANS_BG = "#0F766E", "#E6F6F3"
SUMM, SUMM_BG = "#B45309", "#FFF4E2"
RECO, RECO_BG = "#BE185D", "#FDEBF3"
DB, DB_BG = "#15803D", "#E9F7EE"
EXT, EXT_BG = "#6B7280", "#F3F4F6"
# feature areas of the app screens
READ, AI, SOCIAL, ACCOUNT = "#2563EB", "#D97706", "#E11D48", "#111111"

parts = []


def add(s):
    parts.append(s)


def text(x, y, s, size=14, weight=400, color=INK, anchor="start", family="Poppins", italic=False):
    st = ' font-style="italic"' if italic else ""
    add(f'<text x="{x}" y="{y}" font-family="{family}, sans-serif" font-size="{size}" font-weight="{weight}" '
        f'fill="{color}" text-anchor="{anchor}"{st}>{escape(s)}</text>')


def lines(x, y, rows, size=13, color=INK, gap=None, anchor="start", weight=400):
    gap = gap or size + 6
    for i, r in enumerate(rows):
        text(x, y + i * gap, r, size, weight, color, anchor)


def box(x, y, w, h, stroke, fill, r=14, dash=False, sw=2):
    d = ' stroke-dasharray="8 6"' if dash else ""
    add(f'<rect x="{x}" y="{y}" width="{w}" height="{h}" rx="{r}" fill="{fill}" stroke="{stroke}" stroke-width="{sw}"{d}/>')


def band(x, y, w, h, color, bg, title, sub):
    box(x, y, w, h, color, bg, r=20, sw=2.5)
    add(f'<rect x="{x}" y="{y}" width="{w}" height="46" rx="20" fill="{color}"/>')
    add(f'<rect x="{x}" y="{y + 26}" width="{w}" height="20" fill="{color}"/>')
    text(x + 22, y + 31, title, 18, 700, "#FFFFFF")
    text(x + w - 22, y + 31, sub, 14, 500, "#FFFFFF", "end")


def chip(x, y, w, h, title, rows, accent, fill="#FFFFFF", dash=False):
    box(x, y, w, h, accent, fill, r=10, dash=dash, sw=1.6)
    if not dash:
        add(f'<rect x="{x}" y="{y}" width="7" height="{h}" rx="3" fill="{accent}"/>')
    text(x + 18, y + 25, title, 15, 700, accent if accent != ACCOUNT else INK)
    lines(x + 18, y + 46, rows, 12.5, "#333333", 18)


def arrow(d, color=INK, label=None, lx=0, ly=0, dash=False, both=False, la="start", lc=None):
    m = color.strip("#")
    da = ' stroke-dasharray="9 7"' if dash else ""
    ms = f' marker-start="url(#s{m})"' if both else ""
    add(f'<path d="{d}" fill="none" stroke="{color}" stroke-width="2.6"{da} marker-end="url(#e{m})"{ms}/>')
    if label:
        tw = len(label) * 7.4 + 16
        bx = lx - (tw / 2 if la == "middle" else (tw - 8 if la == "end" else 8))
        add(f'<rect x="{bx}" y="{ly - 16}" width="{tw}" height="23" rx="11" fill="{PAPER}" stroke="{color}" stroke-width="1.2"/>')
        text(lx, ly, label, 12.5, 600, lc or color, la)


colors = [INK, GATE, TRANS, SUMM, RECO, DB, EXT]
defs = "".join(
    f'<marker id="e{c.strip("#")}" markerWidth="12" markerHeight="12" refX="10" refY="6" orient="auto" markerUnits="userSpaceOnUse">'
    f'<path d="M0,0 L12,6 L0,12 z" fill="{c}"/></marker>'
    f'<marker id="s{c.strip("#")}" markerWidth="12" markerHeight="12" refX="2" refY="6" orient="auto" markerUnits="userSpaceOnUse">'
    f'<path d="M12,0 L0,6 L12,12 z" fill="{c}"/></marker>' for c in colors)
add(f'<defs>{defs}</defs>')
add(f'<rect width="{W}" height="{H}" fill="{PAPER}"/>')

# ---------- title ----------
text(40, 62, "BIBLIOGRAM", 44, 700, INK, family="Playfair Display")
text(330, 60, "System architecture & data flow", 22, 500, MUTED)
text(W - 40, 60, "Born into one world. Free to live in many.", 20, 400, INK, "end", "Playfair Display", italic=True)
add(f'<line x1="40" y1="84" x2="{W - 40}" y2="84" stroke="{INK}" stroke-width="1.5"/>')

# ---------- left column ----------
box(40, 140, 220, 200, CLIENT, "#FFFFFF", sw=2.5)
text(150, 180, "USERS", 18, 700, INK, "middle")
lines(150, 212, ["Readers", "Authors"], 15, INK, 22, "middle", 600)
lines(150, 270, ["web browser today", "phone app next", "(iOS / Android)"], 12.5, MUTED, 18, "middle")

box(40, 420, 220, 230, GATE, "#FFFFFF", sw=2)
text(150, 455, "SECURITY", 16, 700, GATE, "middle")
lines(58, 485, ["• JWT login tokens", "• bcrypt password hashes", "• CORS + 2 MB body limit",
                "• API keys only in .env", "• confirm before deleting", "  posts & messages"], 12.5, "#333333", 22)

box(40, 720, 220, 300, SUMM, "#FFFFFF", sw=2)
text(150, 755, "BACKGROUND JOBS", 16, 700, SUMM, "middle")
lines(58, 785, ["prewrite.py (Qwen, local GPU)", "• queue: books asked for", "  first, then oldest quick", "  summaries",
                "• --loop: checks every 10 min", "", "Groq polishing", "• max 30 a day (DAILY_LIMIT)",
                "• failed ones retry next day"], 12.5, "#333333", 22)

# ---------- row A: app ----------
band(300, 110, 1520, 250, CLIENT, CLIENT_BG, "BIBLIOGRAM APP",
     "Expo · React Native (web)  ·  expo-router  ·  socket.io client  ·  black & white + genre colours")
screens = [
    ("Welcome", ["“Slide to start”", "tilted fantasy cover wall"], ACCOUNT),
    ("Login / Register", ["reader or author account", "token kept in AsyncStorage"], ACCOUNT),
    ("Home shelves", ["genre rows, genre colours", "red-heart likes"], READ),
    ("Search", ["books + people"], READ),
    ("Book details", ["blurred cover, Read,", "Summary, similar books"], READ),
    ("Reader", ["chapters, translate,", "progress per chapter"], READ),
    ("Summary", ["quick → polished →", "detailed, Polished/Original"], AI),
    ("For You", ["personal", "recommendations"], AI),
    ("My Space / Profile", ["avatar, posts, likes,", "reading tracker"], SOCIAL),
    ("Follow", ["followers / following", "Instagram-style"], SOCIAL),
    ("Community", ["posts, likes, comments,", "book reviews"], SOCIAL),
    ("Messages", ["live DMs, typing, unread", "red dot, unsend"], SOCIAL),
]
for i, (t, rows, c) in enumerate(screens):
    cx, cy = 322 + (i % 6) * 247, 172 + (i // 6) * 92
    chip(cx, cy, 235, 80, t, rows, c)

arrow("M260,240 H296", INK, both=True)

# ---------- row B: gateway ----------
band(300, 430, 1520, 220, GATE, GATE_BG, "API GATEWAY", "Node.js  ·  Express 5  ·  Socket.io  ·  port 4000")
mods = [
    ("Auth & accounts", ["/auth/register, /login", "/me, profile edit", "/me/avatar (pictures)"]),
    ("Books & shelves", ["/shelves, /books/:id", "/search, /people", "/welcome-covers"]),
    ("Likes & reading", ["/books/:id/like", "/me/progress", "reading activity"]),
    ("Follows", ["follow / unfollow", "/users/:name", "/users/:name/feed"]),
    ("Community", ["/community, /posts", "likes, comments", "book reviews"]),
    ("Chat · Socket.io", ["/conversations", "live push, typing", "unread, unsend"]),
    ("Model proxy", ["/books/:id/reader", "/summaries + jobs", "/recommend, /similar"]),
]
for i, (t, rows) in enumerate(mods):
    chip(320 + i * 212, 492, 202, 140, t, rows, GATE)

arrow("M700,362 V426", INK, "REST · JSON · JWT", 712, 400, both=True)
arrow("M1560,362 V426", RECO, "Socket.io · live chat", 1572, 400, both=True)

# ---------- row C: models ----------
band(300, 720, 480, 300, TRANS, TRANS_BG, "TRANSLATION", "Node.js · port 5000")
lines(322, 800, ["• Translates chapters and pages", "  into many languages in the reader",
                 "• Noto fonts for every script",
                 "• Exports translated PDFs",
                 "• Caches books & translations"], 14, "#1F2937", 24)
chip(322, 930, 436, 72, "Google Translate  (cloud)", ["google-translate-api-x"], EXT, EXT_BG, dash=True)

band(820, 720, 560, 300, SUMM, SUMM_BG, "SUMMARY MODEL", "Python FastAPI · port 8001")
stages = [
    ("1 · Quick", ["booksum extractive", "picks key sentences", "~10 s, first open"], SUMM, False),
    ("2 · Polish", ["Groq gpt-oss-120b", "checks: no new names,", "headings, 80–175 w"], EXT, True),
    ("3 · Detailed", ["Qwen3-4B, 4-bit", "local GPU, ~5 min", "replaces quick one"], SUMM, False),
]
for i, (t, rows, c, d) in enumerate(stages):
    chip(838 + i * 178, 782, 166, 112, t, rows, c, EXT_BG if d else "#FFFFFF", dash=d)
arrow("M1005,838 H1014", SUMM)
arrow("M1183,838 H1192", SUMM)
add(f'<path d="M1270,896 V912 H1097 V900" fill="none" stroke="{SUMM}" stroke-width="2" stroke-dasharray="5 4" marker-end="url(#e{SUMM.strip("#")})"/>')
text(1184, 930, "detailed text is polished by Groq again", 12, 500, SUMM, "middle")
lines(840, 960, ["Types: gist · chapter · page · blurb   (blurbs: 100–150 words,",
                 "no spoilers, prompt in blurb_prompt.txt)"], 12.5, "#1F2937", 20)

band(1420, 720, 400, 300, RECO, RECO_BG, "RECOMMENDATION", "FastAPI · port 8002")
lines(1442, 800, ["• Content: all-MiniLM-L6-v2", "  embeddings of every catalog book",
                  "• Collaborative: hybrid model", "  trained on Book-Crossing ratings",
                  "• /recommend → For You", "• /similar → More like this",
                  "• POST /reload after new books"], 14, "#1F2937", 24)

arrow("M540,652 V716", GATE, "translate", 552, 690)
arrow("M1100,652 V716", GATE, "summaries · jobs", 1112, 690)
arrow("M1680,652 V716", GATE, "recommend · similar", 1692, 690, la="start")

# ---------- row D: databases ----------
band(300, 1100, 1520, 320, DB, DB_BG, "MONGODB 8", "local server · 4 databases")
dbs = [
    (320, 360, "bibliogram_users", "used by the gateway",
     ["users  ·  avatars", "likes  ·  progress  ·  activity", "follows", "posts  ·  post_likes  ·  comments",
      "conversations  ·  messages"]),
    (700, 280, "bibliogram", "translation service",
     ["books (reader copies)", "cached translations"]),
    (1000, 380, "bibliogram_summaries", "summary model",
     ["summaries", "  quick · refined_summary", "  detailed · prewritten_at", "  one per book + type + chapter"]),
    (1400, 400, "bibliogram_books", "the catalog",
     ["books  (title, author, genre,", "  cover, blurb, contents)", "book_chapters  (full text)"]),
]
for x, w, name, sub, rows in dbs:
    box(x, 1162, w, 238, DB, "#FFFFFF", r=12, sw=1.8)
    add(f'<ellipse cx="{x + 30}" cy="1192" rx="12" ry="5" fill="none" stroke="{DB}" stroke-width="2"/>')
    add(f'<path d="M{x + 18},1192 V1208 A12,5 0 0 0 {x + 42},1208 V1192" fill="none" stroke="{DB}" stroke-width="2"/>')
    text(x + 52, 1200, name, 16, 700, DB)
    text(x + 18, 1232, sub, 12.5, 500, MUTED)
    lines(x + 18, 1262, rows, 13, "#1F2937", 22)

arrow("M300,600 H278 V1300 H316", GATE, "users · social · chat", 286, 1080, la="start")
arrow("M740,1022 V1158", TRANS)
arrow("M1100,1022 V1158", SUMM, "saves", 1112, 1080)
arrow("M1290,1022 V1060 H1480 V1158", SUMM, "reads chapters", 1340, 1052, la="start")
arrow("M1400,652 V1158", GATE, "catalog", 1390, 1080, la="end")
arrow("M1700,1022 V1158", RECO, "reads catalog", 1712, 1080)

# ---------- right column: sources & import ----------
text(2010, 128, "BOOK SOURCES", 15, 700, EXT, "middle")
chip(1860, 142, 140, 110, "Open Library", ["cover images", "ISBNs"], EXT, EXT_BG, dash=True)
chip(2020, 142, 140, 110, "Gutenberg", ["public-domain", "book texts"], EXT, EXT_BG, dash=True)
arrow("M1860,198 H1824", EXT, dash=True)
text(2010, 278, "covers → shown in app", 12.5, 600, EXT, "middle")

box(1860, 720, 300, 300, DB, "#FFFFFF", sw=2)
text(2010, 755, "IMPORT SCRIPTS", 16, 700, DB, "middle")
lines(1878, 788, ["data/scripts 01 – 06", "• fetch clean Gutenberg books", "• keep only books with a", "  table of contents",
                  "• split into chapters", "• attach Open Library covers", "• no adult / double-", "  meaning titles",
                  "• then reload recommender"], 12.5, "#1F2937", 23)
arrow("M1930,254 V716", EXT, dash=True)
arrow("M2090,254 V716", EXT, dash=True)
arrow("M2010,1022 V1300 H1804", DB, "import", 2022, 1180)

# ---------- legend ----------
ly = 1478
text(40, ly + 5, "LEGEND", 14, 700, INK)
items = [(CLIENT, "App (client)"), (GATE, "Gateway"), (TRANS, "Translation"), (SUMM, "Summary"), (RECO, "Recommendation"),
         (DB, "Database"), (EXT, "External / cloud")]
x = 130
for c, t in items:
    add(f'<rect x="{x}" y="{ly - 10}" width="18" height="18" rx="4" fill="{c}"/>')
    text(x + 26, ly + 4, t, 13, 500, INK)
    x += 44 + len(t) * 8
add(f'<path d="M{x + 10},{ly} H{x + 60}" stroke="{INK}" stroke-width="2.6" marker-end="url(#e111111)"/>')
text(x + 70, ly + 4, "request", 13, 500, INK)
x += 150
add(f'<path d="M{x + 10},{ly} H{x + 60}" stroke="{INK}" stroke-width="2.6" marker-end="url(#e111111)" marker-start="url(#s111111)"/>')
text(x + 70, ly + 4, "two-way", 13, 500, INK)
x += 150
add(f'<path d="M{x + 10},{ly} H{x + 60}" stroke="{EXT}" stroke-width="2.6" stroke-dasharray="9 7" marker-end="url(#e6B7280)"/>')
text(x + 70, ly + 4, "external source", 13, 500, INK)
text(W - 40, ly + 4, "Accent strip on app screens:  blue = reading · amber = AI · rose = social · black = account",
     13, 500, MUTED, "end")
text(W - 40, ly + 30, "Dev: one launch.json runs all 5 servers (4000 · 5000 · 8001 · 8002 · 8081)", 12.5, 400, MUTED, "end")

svg = f'<svg xmlns="http://www.w3.org/2000/svg" width="{W}" height="{H}" viewBox="0 0 {W} {H}">' + "".join(parts) + "</svg>"
(OUT / "bibliogram-architecture.svg").write_text(svg, encoding="utf-8")
(OUT / "bibliogram-architecture.html").write_text(
    '<!doctype html><html><head><meta charset="utf-8">'
    '<link href="https://fonts.googleapis.com/css2?family=Playfair+Display:ital,wght@0,400;0,700;1,400&'
    'family=Poppins:wght@400;500;600;700&display=swap" rel="stylesheet">'
    f'<style>html,body{{margin:0;background:{PAPER}}}</style></head><body>{svg}</body></html>', encoding="utf-8")
print("written", OUT)
