"""
database.py — SQLite persistence via raw sqlite3 + aiosqlite.
Stores conversation messages and request logs for local stats.
"""
from __future__ import annotations

import json
import logging
import sqlite3
from datetime import datetime, timezone
from pathlib import Path
from typing import Any, List, Optional, Tuple

import aiosqlite

logger = logging.getLogger(__name__)

DB_PATH = Path(__file__).parent.parent / "conversations.db"


# ──────────────────────────────────────────────
#  Schema
# ──────────────────────────────────────────────

CREATE_CONVERSATIONS_SQL = """
CREATE TABLE IF NOT EXISTS conversations (
    id               INTEGER PRIMARY KEY AUTOINCREMENT,
    conversation_id  TEXT NOT NULL,
    role             TEXT NOT NULL,
    content          TEXT NOT NULL,
    sources          TEXT,       -- JSON blob
    latency_ms       REAL,
    created_at       TEXT NOT NULL
);
"""

CREATE_REQUEST_LOG_SQL = """
CREATE TABLE IF NOT EXISTS request_log (
    id          INTEGER PRIMARY KEY AUTOINCREMENT,
    endpoint    TEXT NOT NULL,
    status      TEXT NOT NULL,
    latency_ms  REAL NOT NULL,
    created_at  TEXT NOT NULL,
    error       TEXT
);
"""

CREATE_INDEXES_SQL = [
    "CREATE INDEX IF NOT EXISTS idx_conv_id ON conversations(conversation_id);",
    "CREATE INDEX IF NOT EXISTS idx_req_created ON request_log(created_at);",
]


def _now() -> str:
    return datetime.now(timezone.utc).isoformat()


def init_db_sync() -> None:
    """Called once at startup to ensure schema exists (sync, pre-event-loop)."""
    conn = sqlite3.connect(str(DB_PATH))
    try:
        conn.execute(CREATE_CONVERSATIONS_SQL)
        conn.execute(CREATE_REQUEST_LOG_SQL)
        for idx in CREATE_INDEXES_SQL:
            conn.execute(idx)
        conn.commit()
    finally:
        conn.close()
    logger.info("SQLite database initialised at %s", DB_PATH)


# ──────────────────────────────────────────────
#  Conversations
# ──────────────────────────────────────────────

async def save_message(
    conversation_id: str,
    role: str,
    content: str,
    sources: Optional[List[dict]] = None,
    latency_ms: Optional[float] = None,
) -> None:
    async with aiosqlite.connect(str(DB_PATH)) as db:
        await db.execute(
            """INSERT INTO conversations
               (conversation_id, role, content, sources, latency_ms, created_at)
               VALUES (?, ?, ?, ?, ?, ?)""",
            (
                conversation_id,
                role,
                content,
                json.dumps(sources) if sources else None,
                latency_ms,
                _now(),
            ),
        )
        await db.commit()


async def get_messages(conversation_id: str) -> List[dict]:
    async with aiosqlite.connect(str(DB_PATH)) as db:
        db.row_factory = aiosqlite.Row
        async with db.execute(
            "SELECT * FROM conversations WHERE conversation_id=? ORDER BY id ASC",
            (conversation_id,),
        ) as cur:
            rows = await cur.fetchall()
    result = []
    for row in rows:
        d = dict(row)
        d["sources"] = json.loads(d["sources"]) if d["sources"] else None
        result.append(d)
    return result


async def list_conversations(limit: int = 20, offset: int = 0) -> Tuple[List[dict], int]:
    async with aiosqlite.connect(str(DB_PATH)) as db:
        db.row_factory = aiosqlite.Row
        async with db.execute(
            """SELECT conversation_id,
                      COUNT(*) as message_count,
                      MIN(created_at) as created_at,
                      MAX(created_at) as last_message_at
               FROM conversations
               GROUP BY conversation_id
               ORDER BY MAX(created_at) DESC
               LIMIT ? OFFSET ?""",
            (limit, offset),
        ) as cur:
            rows = await cur.fetchall()

        async with db.execute(
            "SELECT COUNT(DISTINCT conversation_id) as total FROM conversations"
        ) as cur:
            total_row = await cur.fetchone()
            total = total_row["total"] if total_row else 0

    return [dict(r) for r in rows], total


async def delete_conversation(conversation_id: str) -> bool:
    async with aiosqlite.connect(str(DB_PATH)) as db:
        cur = await db.execute(
            "DELETE FROM conversations WHERE conversation_id=?", (conversation_id,)
        )
        await db.commit()
        return cur.rowcount > 0


# ──────────────────────────────────────────────
#  Request log
# ──────────────────────────────────────────────

async def log_request(endpoint: str, status: str, latency_ms: float, error: Optional[str] = None) -> None:
    async with aiosqlite.connect(str(DB_PATH)) as db:
        await db.execute(
            "INSERT INTO request_log (endpoint, status, latency_ms, created_at, error) VALUES (?, ?, ?, ?, ?)",
            (endpoint, status, latency_ms, _now(), error),
        )
        await db.commit()


async def get_local_stats() -> dict:
    today = datetime.now(timezone.utc).strftime("%Y-%m-%d")
    async with aiosqlite.connect(str(DB_PATH)) as db:
        db.row_factory = aiosqlite.Row
        async with db.execute(
            "SELECT COUNT(*) as cnt FROM request_log WHERE endpoint='/api/query' AND created_at LIKE ? AND status='success'",
            (f"{today}%",),
        ) as cur:
            row = await cur.fetchone()
            total_today = row["cnt"] if row else 0

        async with db.execute(
            "SELECT AVG(latency_ms) as avg_lat FROM request_log WHERE endpoint='/api/query' AND status='success'"
        ) as cur:
            row = await cur.fetchone()
            avg_lat = row["avg_lat"] if row else None

        async with db.execute(
            "SELECT COUNT(*) as cnt FROM request_log WHERE created_at LIKE ? AND status='error'",
            (f"{today}%",),
        ) as cur:
            row = await cur.fetchone()
            errors_today = row["cnt"] if row else 0

    return {
        "total_queries_today": total_today,
        "avg_latency_ms": round(avg_lat, 2) if avg_lat else None,
        "error_count_today": errors_today,
    }
