import os
from pathlib import Path

from pymongo import MongoClient  # type: ignore[import-not-found]


def load_dotenv():
    """Load environment variables from a local .env file without an external dependency."""
    env_file = Path.cwd() / ".env"
    if not env_file.is_file():
        return

    with env_file.open(encoding="utf-8") as file:
        for line in file:
            line = line.strip()
            if not line or line.startswith("#") or "=" not in line:
                continue
            key, value = line.split("=", 1)
            key = key.strip()
            value = value.strip().strip('"').strip("'")
            os.environ.setdefault(key, value)


load_dotenv()

MONGODB_URI = os.getenv("MONGODB_URI")
MONGODB_DATABASE = os.getenv("MONGODB_DATABASE")

client = MongoClient(MONGODB_URI)

db = client[MONGODB_DATABASE]


def test_connection():
    try:
        client.admin.command("ping")
        print("MongoDB connection successful!")
        print("Database:", MONGODB_DATABASE)

    except Exception as e:
        print("MongoDB connection failed!")
        print(e)


if __name__ == "__main__":
    test_connection()