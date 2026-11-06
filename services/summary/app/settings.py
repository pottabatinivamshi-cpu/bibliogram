import os

from dotenv import load_dotenv

load_dotenv()

# Books server: the catalog + cleaned chapters written by data/scripts/03_fetch_texts.py
BOOKS_MONGO_URI = os.getenv("BOOKS_MONGO_URI", "mongodb://127.0.0.1:27017")
BOOKS_DB = os.getenv("BOOKS_DB", "bibliogram_books")

# Summary server: same variable names as run_txt.py / refine_summaries.py, so the CLI tools write to the same place
SUMMARY_MONGO_URI = os.getenv("MONGODB_URI") or "mongodb://127.0.0.1:27017"
SUMMARY_DB = os.getenv("MONGODB_DATABASE") or "bibliogram_summaries"
SUMMARY_COLLECTION = os.getenv("MONGO_COLLECTION", "summaries")

# "auto" = best local Qwen3 for this hardware (falls back to extractive if torch is missing), "none" = extractive only
SUMMARY_MODEL = os.getenv("SUMMARY_MODEL", "auto")
