"""Bibliogram recommendation service.

    GET  /health
    GET  /similar/{book_id}?n=6           "more like this" from Bibliogram's catalog
    POST /recommend                       for app users: {"read": {"gutenberg-1342": 5}, "favouriteGenres": ["Horror"]}
    GET  /trained/users                   Book-Crossing user ids that make good demos
    GET  /trained/recommend/{user_id}     the original hybrid model with explanations (notebook 11)
    POST /reload                          re-read the catalog after new books are imported

Run from services/recommendation:  python -m uvicorn app.main:app --port 8002
"""
from dotenv import load_dotenv

load_dotenv()

from fastapi import FastAPI, HTTPException  # noqa: E402
from fastapi.middleware.cors import CORSMiddleware  # noqa: E402
from pydantic import BaseModel, Field  # noqa: E402

from . import catalog  # noqa: E402
from . import trained_model as tm  # noqa: E402

app = FastAPI(title="Bibliogram Recommendation Service")
app.add_middleware(CORSMiddleware, allow_origins=["*"], allow_methods=["*"], allow_headers=["*"])
catalog.load()


class RecommendRequest(BaseModel):
    read: dict[str, float] = Field(default_factory=dict)   # bookId -> rating 1-5, 0 = read but not rated
    favouriteGenres: list[str] = Field(default_factory=list)
    n: int = Field(10, ge=1, le=50)


@app.get("/health")
def health():
    return {"status": "ok", "catalogBooks": len(catalog.books), "trainedUsers": len(tm.user_to_index),
            "trainedBooks": len(tm.book_isbns),
            "catalogBooksInTrainedData": sum(s is not None for s in catalog.reader_stats)}


@app.get("/similar/{book_id}")
def similar(book_id: str, n: int = 6):
    res = catalog.similar(book_id, n)
    if res is None:
        raise HTTPException(404, f"no book {book_id}")
    return res


@app.post("/recommend")
def recommend(req: RecommendRequest):
    return catalog.recommend(req.read, req.favouriteGenres, req.n)


@app.get("/trained/users")
def trained_users(n: int = 15):
    return tm.get_valid_user_ids(n)


@app.get("/trained/recommend/{user_id}")
def trained_recommend(user_id: int, n: int = 10):
    res = tm.recommend(user_id, n)
    if res is None:
        raise HTTPException(404, f"user {user_id} is not in the trained model; try GET /trained/users")
    return res


@app.post("/reload")
def reload():
    return {"catalogBooks": catalog.load()}
