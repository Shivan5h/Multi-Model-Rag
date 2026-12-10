"""
rag_client.py — async httpx wrapper around the remote Colab RAG API.
Handles retries (network errors only), timeouts, and latency measurement.
"""
from __future__ import annotations

import asyncio
import logging
import time
from typing import Any, List, Optional, Tuple

import httpx

from app.config import settings

logger = logging.getLogger(__name__)

# Timeouts — uploads/ingestion can take much longer on Colab GPU
# Override at call-site; base timeout comes from settings.
_INGEST_TIMEOUT = httpx.Timeout(
    connect=30.0,
    read=300.0,   # PDF processing on GPU can take several minutes
    write=120.0,  # large file upload write phase
    pool=5.0,
)
_QUERY_TIMEOUT = httpx.Timeout(
    connect=15.0,
    read=120.0,   # LLM generation can be slow on Colab
    write=15.0,
    pool=5.0,
)
_DEFAULT_TIMEOUT = httpx.Timeout(settings.request_timeout)

# Module-level client — shared across requests, closed on shutdown
_client: Optional[httpx.AsyncClient] = None


def get_client() -> httpx.AsyncClient:
    global _client
    if _client is None or _client.is_closed:
        _client = httpx.AsyncClient(
            timeout=httpx.Timeout(settings.request_timeout),
            limits=httpx.Limits(max_keepalive_connections=20, max_connections=50),
            follow_redirects=True,
        )
    return _client


async def close_client() -> None:
    global _client
    if _client and not _client.is_closed:
        await _client.aclose()
        _client = None


# ──────────────────────────────────────────────
#  Retry logic (connection errors only)
# ──────────────────────────────────────────────

# Only pure connection failures are retried — NOT timeouts.
# A ReadTimeout means the server IS processing; retrying just multiplies wait time.
_RETRYABLE = (httpx.ConnectError, httpx.RemoteProtocolError)


async def _request_with_retry(
    method: str,
    endpoint: str,
    timeout: Optional[httpx.Timeout] = None,
    **kwargs: Any,
) -> Tuple[httpx.Response, float]:
    """
    Executes the request with up to settings.max_retries connection-error retries.
    Timeout errors are NOT retried — they mean the server is busy/slow, not broken.
    Returns (response, latency_ms).  Raises on timeout / 4xx / 5xx.
    """
    client = get_client()
    url = f"{settings.rag_base_url}{endpoint}"
    attempts = settings.max_retries + 1
    last_exc: Optional[Exception] = None
    effective_timeout = timeout or _DEFAULT_TIMEOUT

    for attempt in range(1, attempts + 1):
        t0 = time.perf_counter()
        try:
            response = await client.request(
                method, url, timeout=effective_timeout, **kwargs
            )
            latency_ms = (time.perf_counter() - t0) * 1000
            logger.info(
                "RAG %s %s → %d | %.1f ms (attempt %d/%d)",
                method,
                endpoint,
                response.status_code,
                latency_ms,
                attempt,
                attempts,
            )
            return response, latency_ms
        except httpx.TimeoutException as exc:
            # Timeout = server is processing; do NOT retry, just propagate
            latency_ms = (time.perf_counter() - t0) * 1000
            logger.warning(
                "RAG %s %s timed out after %.1f ms: %s",
                method, endpoint, latency_ms, type(exc).__name__,
            )
            raise
        except _RETRYABLE as exc:
            latency_ms = (time.perf_counter() - t0) * 1000
            last_exc = exc
            logger.warning(
                "RAG %s %s network error (attempt %d/%d): %s",
                method,
                endpoint,
                attempt,
                attempts,
                exc,
            )
            if attempt < attempts:
                await asyncio.sleep(0.5 * attempt)  # exponential back-off

    raise last_exc  # type: ignore[misc]


# ──────────────────────────────────────────────
#  Public API
# ──────────────────────────────────────────────

async def health() -> Tuple[dict, float]:
    """GET /health"""
    resp, lat = await _request_with_retry(
        "GET", "/health",
        timeout=httpx.Timeout(connect=10.0, read=15.0, write=5.0, pool=5.0),
    )
    resp.raise_for_status()
    return resp.json(), lat


async def stats() -> Tuple[dict, float]:
    """GET /stats"""
    resp, lat = await _request_with_retry(
        "GET", "/stats",
        timeout=httpx.Timeout(connect=10.0, read=15.0, write=5.0, pool=5.0),
    )
    resp.raise_for_status()
    return resp.json(), lat


async def ingest_file(
    filename: str,
    file_data: bytes,
    content_type: str,
    file_type: Optional[str] = None,
) -> Tuple[dict, float]:
    """POST /ingest — multipart file upload.

    Uses a generous 300s read timeout because PDF/image processing
    on Colab GPU can take several minutes for large files.
    """
    files = {"file": (filename, file_data, content_type)}
    data = {"type": file_type} if file_type else {}
    resp, lat = await _request_with_retry(
        "POST", "/ingest",
        timeout=_INGEST_TIMEOUT,
        files=files,
        data=data,
    )
    resp.raise_for_status()
    return resp.json(), lat


async def ingest_text(source_type: str, content: str) -> Tuple[dict, float]:
    """POST /ingest-text — JSON body."""
    payload = {"source_type": source_type, "content": content}
    resp, lat = await _request_with_retry(
        "POST", "/ingest-text",
        timeout=_INGEST_TIMEOUT,
        json=payload,
    )
    resp.raise_for_status()
    return resp.json(), lat


async def query(query_text: str, include_live_data: bool = False) -> Tuple[dict, float]:
    """POST /query — LLM generation can be slow on Colab."""
    payload = {"query": query_text, "include_live_data": include_live_data}
    resp, lat = await _request_with_retry(
        "POST", "/query",
        timeout=_QUERY_TIMEOUT,
        json=payload,
    )
    resp.raise_for_status()
    return resp.json(), lat


async def evaluate(query: str, answer: str, contexts: List[str]) -> Tuple[dict, float]:
    """POST /eval — Groq LLM as a judge for RAG evaluation."""
    payload = {"query": query, "answer": answer, "contexts": contexts}
    resp, lat = await _request_with_retry(
        "POST", "/eval",
        timeout=_QUERY_TIMEOUT,
        json=payload,
    )
    resp.raise_for_status()
    return resp.json(), lat


async def ping() -> Tuple[bool, Optional[float], Optional[str]]:
    """
    Lightweight ping — used by /api/test-connection.
    Returns (reachable, latency_ms, error_message).
    """
    try:
        _, lat = await health()
        return True, lat, None
    except _RETRYABLE as exc:
        return False, None, str(exc)
    except httpx.HTTPStatusError as exc:
        return False, None, f"HTTP {exc.response.status_code}"
    except Exception as exc:  # noqa: BLE001
        return False, None, str(exc)
