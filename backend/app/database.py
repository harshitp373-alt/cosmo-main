"""SQLite storage for accounts, sessions, uploaded PDFs, and their search index."""

import os
import sqlite3
from contextlib import contextmanager
from pathlib import Path
from collections.abc import Iterator


DEFAULT_DB_PATH = Path(__file__).resolve().parent.parent / "data" / "cosmos.sqlite3"


def db_path() -> Path:
    """Resolve the database location at call time so tests can isolate storage."""
    return Path(os.getenv("COSMOS_DB_PATH", str(DEFAULT_DB_PATH))).expanduser().resolve()


def document_dir() -> Path:
    """Resolve the private PDF storage directory."""
    default = Path(__file__).resolve().parent.parent / "data" / "uploads"
    return Path(os.getenv("COSMOS_DOCUMENTS_DIR", str(default))).expanduser().resolve()


@contextmanager
def connect() -> Iterator[sqlite3.Connection]:
    """Open a short-lived SQLite connection and always close it after use."""
    path = db_path()
    path.parent.mkdir(parents=True, exist_ok=True)
    connection = sqlite3.connect(path, timeout=10)
    connection.row_factory = sqlite3.Row
    connection.execute("PRAGMA foreign_keys = ON")
    try:
        yield connection
        connection.commit()
    except Exception:
        connection.rollback()
        raise
    finally:
        connection.close()


def initialize_database() -> None:
    """Create missing tables and indexes without dropping or rewriting data."""
    with connect() as connection:
        connection.execute("PRAGMA journal_mode = WAL")
        connection.executescript(
            """
            CREATE TABLE IF NOT EXISTS users (
                id TEXT PRIMARY KEY,
                email TEXT NOT NULL UNIQUE COLLATE NOCASE,
                password_hash TEXT NOT NULL,
                created_at INTEGER NOT NULL
            );
            CREATE TABLE IF NOT EXISTS sessions (
                token_hash TEXT PRIMARY KEY,
                user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
                expires_at INTEGER NOT NULL,
                created_at INTEGER NOT NULL
            );
            CREATE INDEX IF NOT EXISTS sessions_user_id ON sessions(user_id);
            CREATE TABLE IF NOT EXISTS documents (
                id TEXT PRIMARY KEY,
                owner_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
                title TEXT NOT NULL,
                original_filename TEXT NOT NULL,
                storage_key TEXT NOT NULL UNIQUE,
                sha256 TEXT NOT NULL,
                file_size INTEGER NOT NULL,
                page_count INTEGER NOT NULL,
                created_at INTEGER NOT NULL,
                UNIQUE(owner_id, sha256)
            );
            CREATE INDEX IF NOT EXISTS documents_owner_created
                ON documents(owner_id, created_at DESC);
            CREATE TABLE IF NOT EXISTS document_chunks (
                id INTEGER PRIMARY KEY,
                document_id TEXT NOT NULL REFERENCES documents(id) ON DELETE CASCADE,
                owner_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
                chunk_index INTEGER NOT NULL,
                text TEXT NOT NULL
            );
            CREATE VIRTUAL TABLE IF NOT EXISTS document_chunks_fts USING fts5(
                text,
                document_id UNINDEXED,
                owner_id UNINDEXED,
                tokenize = 'unicode61'
            );
            """
        )

