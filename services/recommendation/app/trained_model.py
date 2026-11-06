"""The adaptive hybrid recommender from notebooks 04-11, loaded once at startup.

Same maths as notebook 11 (recommend_books / get_similar_users / explain_recommendation), but the explanation
comes back as data instead of being printed. It only knows the Book-Crossing users and the 2,129 books it was
trained on (identified by ISBN-10)."""
from pathlib import Path

import numpy as np
import pandas as pd
from sklearn.metrics.pairwise import cosine_similarity

ART = Path(__file__).resolve().parent.parent / "artifacts"

books = pd.read_csv(ART / "books_model.csv", usecols=["isbn", "title", "author", "publisher", "Image-URL-L"],
                    dtype={"isbn": str})
ratings = pd.read_csv(ART / "ratings_model.csv", dtype={"ISBN": str})
user_profiles = pd.read_csv(ART / "user_profiles.csv")

content_similarity = np.load(ART / "content_similarity.npy")
predicted_ratings = np.load(ART / "predicted_ratings.npy", mmap_mode="r")   # 534 MB, read from disk on demand
user_features = np.load(ART / "user_features.npy")
user_ids = np.load(ART / "user_ids.npy", allow_pickle=True)
book_isbns = np.load(ART / "book_isbns.npy", allow_pickle=True)

user_to_index = {int(u): i for i, u in enumerate(user_ids)}
isbn_to_index = {str(b): i for i, b in enumerate(book_isbns)}

# Bayesian-average rating per trained book: the "what readers thought" signal reused for Bibliogram's catalog
_stats = ratings.groupby("ISBN")["Book-Rating"].agg(["mean", "count"])
_global_mean, _m = ratings["Book-Rating"].mean(), 10
book_rating_stats = {
    isbn: {"avg": float(r["mean"]), "count": int(r["count"]),
           "score": float((r["count"] * r["mean"] + _m * _global_mean) / (r["count"] + _m) / 10)}
    for isbn, r in _stats.iterrows()
}


def get_user_profile(user_id: int):
    row = user_profiles[user_profiles["User-ID"] == user_id]
    return None if row.empty else row.iloc[0]


def get_user_history(user_id: int) -> pd.DataFrame:
    columns = ["User-ID", "ISBN", "Book-Rating", "title", "author", "publisher"]
    hist = ratings[ratings["User-ID"] == user_id]
    if hist.empty:
        return pd.DataFrame(columns=columns)
    hist = hist.merge(books[["isbn", "title", "author", "publisher"]], left_on="ISBN", right_on="isbn", how="left")
    return hist.sort_values("Book-Rating", ascending=False)[columns].reset_index(drop=True)


def get_valid_user_ids(n: int = 15, min_books: int = 5) -> list[int]:
    eligible = user_profiles[user_profiles["Books_Read"] >= min_books].sort_values("Books_Read", ascending=False)
    return [int(u) for u in eligible["User-ID"].head(n)]


def get_similar_users(user_id: int, k: int = 20):
    idx = user_to_index[user_id]
    sims = cosine_similarity(user_features[idx].reshape(1, -1), user_features)[0]
    order = np.argsort(sims)[::-1]
    return user_ids[order[order != idx][:k]]


def recommend(user_id: int, top_n: int = 10) -> dict | None:
    """Hybrid recommendations + up to three reasons each. None if the user is not in the trained model."""
    if user_id not in user_to_index:
        return None
    user_idx = user_to_index[user_id]
    history = get_user_history(user_id)
    read_isbns = set(history["ISBN"])
    profile = get_user_profile(user_id)
    behaviour = float(profile["Behaviour_Score"]) if profile is not None else 0.0

    # active, consistent raters lean on collaborative (up to 70%); sparse users lean on content
    collaborative_weight = 0.30 + 0.40 * behaviour
    content_weight = 1 - collaborative_weight

    collab = np.array(predicted_ratings[user_idx], dtype=float)
    collab -= collab.min()
    if collab.max() != 0:
        collab /= collab.max()

    content = np.zeros(len(book_isbns))
    for isbn in read_isbns:
        idx = isbn_to_index.get(isbn)
        if idx is not None:
            content += content_similarity[idx]
    if content.max() != 0:
        content /= content.max()

    hybrid = collaborative_weight * collab + content_weight * content
    # another edition of a book the user already rated has a different ISBN, so skip read titles too
    read_titles = {str(t).strip().lower() for t in history["title"].dropna()}
    title_by_index = dict(zip(books["isbn"], books["title"].astype(str).str.strip().str.lower()))
    order = [i for i in np.argsort(hybrid)[::-1]
             if book_isbns[i] not in read_isbns and title_by_index.get(str(book_isbns[i])) not in read_titles][:top_n]

    similar_users = get_similar_users(user_id)
    similar_ratings = ratings[ratings["User-ID"].isin(similar_users)]
    read_idx = {isbn_to_index[i]: i for i in read_isbns if i in isbn_to_index}
    title_of = dict(zip(books["isbn"], books["title"]))

    recs = []
    for i in order:
        isbn = str(book_isbns[i])
        row = books[books["isbn"] == isbn]
        row = row.iloc[0] if not row.empty else None
        reasons = []

        # 1. content match to a specific book this user read
        best = max(((content_similarity[h][i], h_isbn) for h, h_isbn in read_idx.items()), default=(0.0, None))
        if best[1] is not None and best[0] >= 0.3:
            reasons.append(f"{best[0] * 100:.0f}% thematic similarity to '{title_of.get(best[1], best[1])}', "
                           "which you rated highly")
        # 2. common interest with closest-taste readers
        peers = similar_ratings[similar_ratings["ISBN"] == isbn]
        if len(peers):
            reasons.append(f"{int((peers['Book-Rating'] >= 7).sum())} of your {len(similar_users)} closest-taste "
                           f"readers rated this book, averaging {peers['Book-Rating'].mean():.1f}/10")
        # 3. favourite author / publisher
        if profile is not None and row is not None:
            if pd.notna(row["author"]) and row["author"] == profile["Favourite_Author"]:
                reasons.append(f"Written by your favourite author, {row['author']}")
            if pd.notna(row["publisher"]) and row["publisher"] == profile["Favourite_Publisher"]:
                reasons.append(f"Published by your favourite publisher, {row['publisher']}")
        if not reasons:
            reasons.append("Surfaced by the model's overall taste-matching score")

        recs.append({
            "isbn": isbn,
            "title": None if row is None else row["title"],
            "author": None if row is None else row["author"],
            "publisher": None if row is None else row["publisher"],
            "imageUrl": None if row is None else row["Image-URL-L"],
            "contentScore": round(float(content[i]), 4),
            "collaborativeScore": round(float(collab[i]), 4),
            "hybridScore": round(float(hybrid[i]), 4),
            "reasons": reasons,
        })

    return {
        "userId": user_id,
        "profile": None if profile is None else {
            "booksRated": int(len(history)),
            "averageRating": round(float(history["Book-Rating"].mean()), 2) if len(history) else None,
            "behaviourScore": round(float(profile["Behaviour_Score"]), 2),
            "favouriteAuthor": profile["Favourite_Author"],
            "favouritePublisher": profile["Favourite_Publisher"],
        },
        "weights": {"collaborative": round(collaborative_weight, 2), "content": round(content_weight, 2)},
        "liked": [{"title": r["title"], "rating": int(r["Book-Rating"])} for _, r in history.head(5).iterrows()],
        "recommendations": recs,
    }
