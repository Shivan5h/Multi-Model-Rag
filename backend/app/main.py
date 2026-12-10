"""
main.py — FastAPI application with all routes.
"""
from __future__ import annotations

import json
import logging
import time
import uuid
from datetime import datetime, timezone
from pathlib import Path
from typing import Any, Optional

import httpx
from fastapi import FastAPI, File, Form, HTTPException, Query, Request, UploadFile, status
from fastapi.middleware.cors import CORSMiddleware
from fastapi.responses import JSONResponse

from app import database as db
from app import rag_client
from app.config import settings, update_rag_url
from app.logging_conf import setup_logging
from app.models import (
    ConfigResponse,
    ConfigUpdateRequest,
    ConversationDetail,
    ConversationListResponse,
    ConversationMessage,
    ConversationSummary,
    ErrorResponse,
    EvalRequest,
    EvalResponse,
    GuardrailResult,
    HealthResponse,
    IngestResponse,
    IngestTextRequest,
    LocalStats,
    LogsResponse,
    QueryRequest,
    QueryResponse,
    RagStats,
    SourceChunk,
    StatsResponse,
    TestConnectionResponse,
)

setup_logging()
logger = logging.getLogger(__name__)

app = FastAPI(
    title="Financial RAG – Local Proxy Backend",
    version="1.0.0",
    description="Local FastAPI backend that proxies calls to a remote Colab RAG API.",
    docs_url="/docs",
    redoc_url="/redoc",
)

# ──────────────────────────────────────────────
#  CORS — allow localhost on any port (dev + prod build served from 5173/80)
# ──────────────────────────────────────────────
app.add_middleware(
    CORSMiddleware,
    allow_origin_regex=r"http://localhost(:\d+)?",
    allow_credentials=True,
    allow_methods=["*"],
    allow_headers=["*"],
)

LOG_FILE = Path(__file__).parent.parent / "logs" / "app.log"
MAX_BYTES = settings.max_file_size_bytes


# ──────────────────────────────────────────────
#  Lifespan events
# ──────────────────────────────────────────────

@app.on_event("startup")
async def startup() -> None:
    db.init_db_sync()
    logger.info("Local backend started. RAG URL: %s", settings.rag_base_url)


@app.on_event("shutdown")
async def shutdown() -> None:
    await rag_client.close_client()
    logger.info("Local backend shut down.")


# ──────────────────────────────────────────────
#  Global exception handler
# ──────────────────────────────────────────────

@app.exception_handler(Exception)
async def global_exception_handler(request: Request, exc: Exception) -> JSONResponse:
    logger.exception("Unhandled exception on %s %s", request.method, request.url)
    return JSONResponse(
        status_code=500,
        content={"status": "error", "message": str(exc), "code": 500},
    )


# ──────────────────────────────────────────────
#  Helpers
# ──────────────────────────────────────────────

def _mask_url(url: str) -> str:
    """Mask middle section of URL, e.g. https://ab12-cd34.ngrok-free.app → https://*****.ngrok-free.app"""
    try:
        from urllib.parse import urlparse
        p = urlparse(url)
        host = p.hostname or ""
        parts = host.split(".")
        if len(parts) >= 3:
            masked = f"{p.scheme}://*****." + ".".join(parts[1:])
        else:
            masked = f"{p.scheme}://*****"
        return masked
    except Exception:
        return "*****"


def _rag_offline_503() -> HTTPException:
    return HTTPException(
        status_code=503,
        detail={
            "status": "error",
            "message": (
                "The Colab RAG backend is unreachable. "
                "Please update the RAG URL via the Config modal."
            ),
            "code": 503,
        },
    )


def _format_http_error(exc: httpx.HTTPStatusError) -> str:
    try:
        data = exc.response.json()
        if isinstance(data, dict):
            return data.get("message") or data.get("detail") or str(data)
        return str(data)
    except Exception:
        return exc.response.text or f"HTTP {exc.response.status_code}"


# ──────────────────────────────────────────────
#  Health
# ──────────────────────────────────────────────

@app.get("/api/health", response_model=HealthResponse, tags=["system"])
async def health():
    try:
        rag_data, _ = await rag_client.health()
        return HealthResponse(
            local_status="healthy",
            rag_status=rag_data.get("status", "unknown"),
            rag_reachable=True,
            rag_detail=rag_data,
        )
    except httpx.ConnectError as exc:
        return HealthResponse(
            local_status="healthy",
            rag_status="offline",
            rag_reachable=False,
            error=str(exc),
        )
    except Exception as exc:
        return HealthResponse(
            local_status="healthy",
            rag_status="error",
            rag_reachable=False,
            error=str(exc),
        )


# ──────────────────────────────────────────────
#  Config
# ──────────────────────────────────────────────

@app.get("/api/config", response_model=ConfigResponse, tags=["system"])
async def get_config():
    return ConfigResponse(
        rag_base_url_masked=_mask_url(settings.rag_base_url),
        request_timeout=settings.request_timeout,
        max_retries=settings.max_retries,
        max_file_size_mb=settings.max_file_size_mb,
    )


@app.post("/api/config", response_model=ConfigResponse, tags=["system"])
async def set_config(body: ConfigUpdateRequest):
    update_rag_url(body.rag_base_url)
    logger.info("RAG URL updated to %s", body.rag_base_url)
    return ConfigResponse(
        rag_base_url_masked=_mask_url(settings.rag_base_url),
        request_timeout=settings.request_timeout,
        max_retries=settings.max_retries,
        max_file_size_mb=settings.max_file_size_mb,
    )


# ──────────────────────────────────────────────
#  Test Connection
# ──────────────────────────────────────────────

@app.get("/api/test-connection", response_model=TestConnectionResponse, tags=["system"])
async def test_connection():
    reachable, latency_ms, error = await rag_client.ping()
    return TestConnectionResponse(
        reachable=reachable,
        latency_ms=round(latency_ms, 2) if latency_ms else None,
        error=error,
    )


# ──────────────────────────────────────────────
#  Ingest — file upload
# ──────────────────────────────────────────────

@app.post("/api/ingest", response_model=IngestResponse, tags=["ingestion"])
async def ingest_file(
    file: UploadFile = File(...),
    type: Optional[str] = Form(None),
):
    # Validate extension — all formats supported except audio and video
    if not settings.is_allowed_file(file.filename or ""):
        ext = Path(file.filename or "").suffix.lstrip(".").lower()
        raise HTTPException(
            status_code=400,
            detail=f"Audio and video formats (.{ext}) are not supported in this document intelligence system.",
        )

    # Read file + size guard
    data = await file.read()
    if len(data) > MAX_BYTES:
        raise HTTPException(
            status_code=413,
            detail=f"File exceeds limit of {settings.max_file_size_mb} MB.",
        )

    t0 = time.perf_counter()
    try:
        rag_resp, rag_lat = await rag_client.ingest_file(
            filename=file.filename or "upload",
            file_data=data,
            content_type=file.content_type or "application/octet-stream",
            file_type=type,
        )
        latency_ms = (time.perf_counter() - t0) * 1000
        await db.log_request("/api/ingest", "success", latency_ms)
        return IngestResponse(
            **rag_resp,
            source_filename=file.filename,
            latency_ms=round(latency_ms, 2),
        )
    except httpx.TimeoutException:
        elapsed = (time.perf_counter() - t0) * 1000
        await db.log_request("/api/ingest", "error", elapsed, "RAG timeout")
        raise HTTPException(
            status_code=504,
            detail=(
                "The RAG backend timed out while processing the file. "
                "Large PDFs or images on Colab/GPU can take several minutes. "
                "Try again — the file may have partially ingested. "
                "You can increase the timeout in config.yaml if needed."
            ),
        )
    except httpx.ConnectError:
        await db.log_request("/api/ingest", "error", (time.perf_counter() - t0) * 1000, "RAG offline")
        raise _rag_offline_503()
    except httpx.HTTPStatusError as exc:
        err_msg = _format_http_error(exc)
        logger.error("Colab RAG /ingest failed (%s): %s", exc.response.status_code, err_msg)
        await db.log_request("/api/ingest", "error", (time.perf_counter() - t0) * 1000, err_msg)
        raise HTTPException(status_code=exc.response.status_code, detail=f"Colab RAG Error: {err_msg}")


# ──────────────────────────────────────────────
#  Ingest — text
# ──────────────────────────────────────────────

@app.post("/api/ingest-text", response_model=IngestResponse, tags=["ingestion"])
async def ingest_text(body: IngestTextRequest):
    t0 = time.perf_counter()
    try:
        rag_resp, rag_lat = await rag_client.ingest_text(body.source_type, body.content)
        latency_ms = (time.perf_counter() - t0) * 1000
        await db.log_request("/api/ingest-text", "success", latency_ms)
        return IngestResponse(**rag_resp, latency_ms=round(latency_ms, 2))
    except httpx.TimeoutException:
        raise HTTPException(
            status_code=504,
            detail="The RAG backend timed out processing the text. Try a smaller chunk.",
        )
    except httpx.ConnectError:
        raise _rag_offline_503()
    except httpx.HTTPStatusError as exc:
        err_msg = _format_http_error(exc)
        logger.error("Colab RAG /ingest-text failed (%s): %s", exc.response.status_code, err_msg)
        await db.log_request("/api/ingest-text", "error", (time.perf_counter() - t0) * 1000, err_msg)
        raise HTTPException(status_code=exc.response.status_code, detail=f"Colab RAG Error: {err_msg}")


# ──────────────────────────────────────────────
#  Query
# ──────────────────────────────────────────────

@app.post("/api/query", response_model=QueryResponse, tags=["query"])
async def query_rag(body: QueryRequest):
    conversation_id = body.conversation_id or f"conv_{uuid.uuid4().hex[:10]}"

    # Save user message first
    await db.save_message(conversation_id, "user", body.query)

    t0 = time.perf_counter()
    try:
        rag_resp, rag_lat = await rag_client.query(body.query, body.include_live_data)
        latency_ms = (time.perf_counter() - t0) * 1000

        answer = rag_resp.get("answer", "")
        sources = rag_resp.get("sources", [])

        # Persist assistant message
        await db.save_message(
            conversation_id,
            "assistant",
            answer,
            sources=sources,
            latency_ms=round(latency_ms, 2),
        )
        await db.log_request("/api/query", "success", latency_ms)

        # Normalise sources
        norm_sources = []
        for s in sources:
            norm_sources.append(
                SourceChunk(
                    chunk_id=str(s.get("chunk_id", "")),
                    source_type=str(s.get("source_type", "")),
                    score=float(s.get("score", 0.0)),
                )
            )

        # Guardrail result
        guardrail_obj = None
        if rag_resp.get("guardrail"):
            g_data = rag_resp["guardrail"]
            guardrail_obj = GuardrailResult(
                grounded_ratio=float(g_data.get("grounded_ratio", 1.0)),
                verified_figures=g_data.get("verified_figures", []),
                unverified_figures=g_data.get("unverified_figures", []),
                hallucination_warning=g_data.get("hallucination_warning"),
            )

        return QueryResponse(
            answer=answer,
            sources=norm_sources,
            latency=rag_resp.get("latency"),
            status=rag_resp.get("status", "success"),
            rewritten_query=rag_resp.get("rewritten_query"),
            guardrail=guardrail_obj,
            conversation_id=conversation_id,
            local_latency_ms=round(latency_ms, 2),
        )
    except httpx.TimeoutException:
        elapsed = (time.perf_counter() - t0) * 1000
        await db.log_request("/api/query", "error", elapsed, "RAG timeout")
        raise HTTPException(
            status_code=504,
            detail=(
                "The RAG backend timed out generating an answer. "
                "The Colab GPU may be under load. Please retry in a moment."
            ),
        )
    except httpx.ConnectError:
        await db.log_request("/api/query", "error", (time.perf_counter() - t0) * 1000, "RAG offline")
        raise _rag_offline_503()
    except httpx.HTTPStatusError as exc:
        err_msg = _format_http_error(exc)
        logger.error("Colab RAG /query failed (%s): %s", exc.response.status_code, err_msg)
        await db.log_request("/api/query", "error", (time.perf_counter() - t0) * 1000, err_msg)
        raise HTTPException(status_code=exc.response.status_code, detail=f"Colab RAG Error: {err_msg}")


# ──────────────────────────────────────────────
#  Evaluation
# ──────────────────────────────────────────────

@app.post("/api/eval", response_model=EvalResponse, tags=["evaluation"])
async def evaluate_rag(body: EvalRequest):
    t0 = time.perf_counter()
    try:
        rag_resp, rag_lat = await rag_client.evaluate(body.query, body.answer, body.contexts)
        latency_ms = (time.perf_counter() - t0) * 1000
        await db.log_request("/api/eval", "success", latency_ms)
        return EvalResponse(
            faithfulness=float(rag_resp.get("faithfulness", 1.0)),
            context_relevance=float(rag_resp.get("context_relevance", 1.0)),
            answer_relevance=float(rag_resp.get("answer_relevance", 1.0)),
            reasoning=str(rag_resp.get("reasoning", "")),
            status=str(rag_resp.get("status", "success")),
        )
    except httpx.TimeoutException:
        raise HTTPException(
            status_code=504,
            detail="The RAG backend timed out during evaluation. Groq LLM may be busy.",
        )
    except httpx.ConnectError:
        raise _rag_offline_503()
    except httpx.HTTPStatusError as exc:
        err_msg = _format_http_error(exc)
        logger.error("Colab RAG /eval failed (%s): %s", exc.response.status_code, err_msg)
        await db.log_request("/api/eval", "error", (time.perf_counter() - t0) * 1000, err_msg)
        raise HTTPException(status_code=exc.response.status_code, detail=f"Colab RAG Error: {err_msg}")


# ──────────────────────────────────────────────
#  Conversations
# ──────────────────────────────────────────────

@app.get("/api/conversations", response_model=ConversationListResponse, tags=["conversations"])
async def list_conversations(
    limit: int = Query(20, ge=1, le=100),
    offset: int = Query(0, ge=0),
):
    rows, total = await db.list_conversations(limit, offset)
    summaries = [
        ConversationSummary(
            conversation_id=r["conversation_id"],
            message_count=r["message_count"],
            created_at=datetime.fromisoformat(r["created_at"]),
            last_message_at=datetime.fromisoformat(r["last_message_at"]),
        )
        for r in rows
    ]
    return ConversationListResponse(
        conversations=summaries,
        total=total,
        limit=limit,
        offset=offset,
    )


@app.get("/api/conversations/{conversation_id}", response_model=ConversationDetail, tags=["conversations"])
async def get_conversation(conversation_id: str):
    msgs = await db.get_messages(conversation_id)
    if not msgs:
        raise HTTPException(status_code=404, detail="Conversation not found")
    messages = [
        ConversationMessage(
            id=m["id"],
            role=m["role"],
            content=m["content"],
            sources=m.get("sources"),
            latency_ms=m.get("latency_ms"),
            timestamp=datetime.fromisoformat(m["created_at"]),
        )
        for m in msgs
    ]
    return ConversationDetail(
        conversation_id=conversation_id,
        messages=messages,
        created_at=messages[0].timestamp,
    )


@app.delete("/api/conversations/{conversation_id}", tags=["conversations"])
async def delete_conversation(conversation_id: str):
    deleted = await db.delete_conversation(conversation_id)
    if not deleted:
        raise HTTPException(status_code=404, detail="Conversation not found")
    return {"status": "deleted", "conversation_id": conversation_id}


# ──────────────────────────────────────────────
#  Stats
# ──────────────────────────────────────────────

@app.get("/api/stats", response_model=StatsResponse, tags=["system"])
async def get_stats():
    local_data = await db.get_local_stats()
    local = LocalStats(**local_data)

    try:
        rag_data, _ = await rag_client.stats()
        rag = RagStats(**rag_data)
        return StatsResponse(rag=rag, local=local, rag_reachable=True)
    except Exception:
        return StatsResponse(rag=None, local=local, rag_reachable=False)


# ──────────────────────────────────────────────
#  Logs
# ──────────────────────────────────────────────

@app.get("/api/logs", response_model=LogsResponse, tags=["system"])
async def get_logs(lines: int = Query(100, ge=1, le=1000)):
    if not LOG_FILE.exists():
        return LogsResponse(lines=[], total_returned=0)
    try:
        with open(LOG_FILE, "r", encoding="utf-8", errors="replace") as f:
            all_lines = f.readlines()
        last = [l.rstrip("\n") for l in all_lines[-lines:]]
        return LogsResponse(lines=last, total_returned=len(last))
    except Exception as exc:
        raise HTTPException(status_code=500, detail=f"Could not read log file: {exc}")
