"""Recommendations over Bibliogram's own catalog (the books in the Books DB).

The trained model only knows Book-Crossing books and users, so for the app:
  * content  - all-MiniLM-L6-v2 embeddings (the model from notebook 05) of title, authors, genres, subjects and
               description; cosine similarity between catalog books
  * readers  - for catalog books whose Open Library ISBNs appear in the trained data, the Bayesian-average rating
               Book-Crossing readers gave them (neutral 0.5 otherwise)
Blended like notebook 11: the more books a user has read, the more weight goes to content."""
import os

import numpy as np
from pymongo import MongoClient
from sentence_transformers import SentenceTransformer

from . import trained_model as tm

BOOKS_MONGO_URI = os.getenv("BOOKS_MONGO_URI", "mongodb://127.0.0.1:27017")
BOOKS_DB = os.getenv("BOOKS_DB", "bibliogram_books")

_encoder = SentenceTransformer("all-MiniLM-L6-v2")
_db = MongoClient(BOOKS_MONGO_URI)[BOOKS_DB]

books: list[dict] = []
index: dict[str, int] = {}
similarity = np.zeros((0, 0))
reader_score = np.zeros(0)
reader_stats: list[dict | None] = []


def _content(b: dict) -> str:
    return ". ".join(filter(None, [
        b["title"],
        "by " + ", ".join(a["name"] for a in b.get("authors", [])),
        "Genres: " + ", ".join(b.get("genres", [])),
        "; ".join(b.get("subjects", [])),
        (b.get("description") or "")[:1000],
    ]))


def load():
    """(Re)load the catalog and rebuild the similarity matrix. Called at startup and by POST /reload."""
    global books, index, similarity, reader_score, reader_stats
    books = list(_db.books.find({}, {"title": 1, "authors": 1, "genres": 1, "subjects": 1, "description": 1,
                                     "isbns": 1, "cover": 1}))
    index = {b["_id"]: i for i, b in enumerate(books)}
    if not books:
        similarity, reader_score, reader_stats = np.zeros((0, 0)), np.zeros(0), []
        return 0
    emb = _encoder.encode([_content(b) for b in books], normalize_embeddings=True)
    similarity = emb @ emb.T
    np.fill_diagonal(similarity, 0)

    reader_stats = []
    for b in books:
        hits = [tm.book_rating_stats[i] for i in b.get("isbns", []) if i in tm.book_rating_stats]
        if hits:
            count = sum(h["count"] for h in hits)
            reader_stats.append({"avg": sum(h["avg"] * h["count"] for h in hits) / count, "count": count,
                                 "score": sum(h["score"] * h["count"] for h in hits) / count})
        else:
            reader_stats.append(None)
    reader_score = np.array([s["score"] if s else 0.5 for s in reader_stats])
    return len(books)


def card(i: int) -> dict:
    b = books[i]
    return {"bookId": b["_id"], "title": b["title"], "authors": [a["name"] for a in b.get("authors", [])],
            "genres": b.get("genres", []), "coverUrl": (b.get("cover") or {}).get("url")}


def similar(book_id: str, n: int = 6) -> list[dict] | None:
    if book_id not in index:
        return None
    sims = similarity[index[book_id]]
    return [{**card(int(i)), "similarity": round(float(sims[i]), 3)} for i in np.argsort(sims)[::-1][:n]]


def recommend(read: dict[str, float], favourite_genres: list[str], n: int = 10) -> dict:
    """read: {bookId: rating 1-5 (or 0 = read, not rated)}. Unknown ids are ignored."""
    read_idx = {index[b]: r for b, r in read.items() if b in index}
    content = np.zeros(len(books))
    for i, r in read_idx.items():
        content += similarity[i] * ((r / 5) if r else 0.8)       # liked books pull harder
    genres = {g.lower() for g in favourite_genres}
    genre = np.array([1.0 if genres & {g.lower() for g in b.get("genres", [])} else 0.0 for b in books])
    if content.max() > 0:
        content /= content.max()

    # same idea as notebook 11's adaptive blend: little history -> lean on what other readers liked
    content_weight = min(0.8, 0.3 + 0.1 * len(read_idx)) if read_idx else 0.0
    genre_weight = (1 - content_weight) * 0.5 if genres else 0.0
    reader_weight = 1 - content_weight - genre_weight
    score = content_weight * content + genre_weight * genre + reader_weight * reader_score

    titles = {i: books[i]["title"] for i in read_idx}
    recs = []
    for i in np.argsort(score)[::-1]:
        if i in read_idx:
            continue
        reasons = []
        if read_idx:
            j = max(read_idx, key=lambda k: similarity[k][i])
            if similarity[j][i] >= 0.35:
                reasons.append(f"{similarity[j][i] * 100:.0f}% similar to '{titles[j]}', which you read")
        matched = [g for g in books[i].get("genres", []) if g.lower() in genres]
        if matched:
            reasons.append(f"Matches your favourite genre: {', '.join(matched)}")
        if reader_stats[i]:
            s = reader_stats[i]
            reasons.append(f"Book-Crossing readers rated it {s['avg']:.1f}/10 ({s['count']} ratings)")
        recs.append({**card(int(i)), "score": round(float(score[i]), 4), "reasons": reasons})
        if len(recs) == n:
            break
    return {"weights": {"content": round(content_weight, 2), "genre": round(genre_weight, 2),
                        "readers": round(reader_weight, 2)}, "recommendations": recs}
