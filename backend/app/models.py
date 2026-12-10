"""
models.py — all pydantic request / response schemas.
"""
from __future__ import annotations

from datetime import datetime
from typing import Any, List, Optional
from pydantic import BaseModel, Field


# ──────────────────────────────────────────────
#  Config
# ──────────────────────────────────────────────

class ConfigUpdateRequest(BaseModel):
    rag_base_url: str = Field(..., description="New ngrok / public URL for the RAG backend")


class ConfigResponse(BaseModel):
    rag_base_url_masked: str
    request_timeout: float
    max_retries: int
    max_file_size_mb: int


# ──────────────────────────────────────────────
#  Health
# ──────────────────────────────────────────────

class RagHealthPayload(BaseModel):
    status: str
    time: Optional[str] = None


class HealthResponse(BaseModel):
    local_status: str
    rag_status: str
    rag_reachable: bool
    rag_detail: Optional[dict] = None
    error: Optional[str] = None


# ──────────────────────────────────────────────
#  Test Connection
# ──────────────────────────────────────────────

class TestConnectionResponse(BaseModel):
    reachable: bool
    latency_ms: Optional[float] = None
    error: Optional[str] = None


# ──────────────────────────────────────────────
#  Ingest
# ──────────────────────────────────────────────

class IngestResponse(BaseModel):
    status: str
    chunks_ingested: Optional[int] = None
    source_type: Optional[str] = None
    total_chunks: Optional[int] = None
    message: Optional[str] = None
    # Local additions
    source_filename: Optional[str] = None
    latency_ms: Optional[float] = None


class IngestTextRequest(BaseModel):
    source_type: str = "text"
    content: str


# ──────────────────────────────────────────────
#  Query
# ──────────────────────────────────────────────

class QueryRequest(BaseModel):
    query: str
    include_live_data: bool = False
    conversation_id: Optional[str] = None


class SourceChunk(BaseModel):
    chunk_id: str
    source_type: str
    score: float


class GuardrailResult(BaseModel):
    grounded_ratio: float = 1.0
    verified_figures: List[str] = []
    unverified_figures: List[str] = []
    hallucination_warning: Optional[str] = None


class QueryResponse(BaseModel):
    answer: str
    sources: List[SourceChunk] = []
    latency: Optional[float] = None
    status: str
    rewritten_query: Optional[str] = None
    guardrail: Optional[GuardrailResult] = None
    # Local additions
    conversation_id: str
    local_latency_ms: Optional[float] = None


class EvalRequest(BaseModel):
    query: str
    answer: str
    contexts: List[str] = []


class EvalResponse(BaseModel):
    faithfulness: float
    context_relevance: float
    answer_relevance: float
    reasoning: str
    status: str


# ──────────────────────────────────────────────
#  Conversations
# ──────────────────────────────────────────────

class ConversationMessage(BaseModel):
    id: int
    role: str  # "user" | "assistant"
    content: str
    sources: Optional[List[dict]] = None
    latency_ms: Optional[float] = None
    timestamp: datetime


class ConversationSummary(BaseModel):
    conversation_id: str
    message_count: int
    created_at: datetime
    last_message_at: datetime


class ConversationDetail(BaseModel):
    conversation_id: str
    messages: List[ConversationMessage]
    created_at: datetime


class ConversationListResponse(BaseModel):
    conversations: List[ConversationSummary]
    total: int
    limit: int
    offset: int


# ──────────────────────────────────────────────
#  Stats
# ──────────────────────────────────────────────

class RagStats(BaseModel):
    total_queries: int
    total_documents: int
    total_chunks: int
    started_at: Optional[str] = None


class LocalStats(BaseModel):
    total_queries_today: int
    avg_latency_ms: Optional[float] = None
    error_count_today: int


class StatsResponse(BaseModel):
    rag: Optional[RagStats] = None
    local: LocalStats
    rag_reachable: bool


# ──────────────────────────────────────────────
#  Logs
# ──────────────────────────────────────────────

class LogsResponse(BaseModel):
    lines: List[str]
    total_returned: int


# ──────────────────────────────────────────────
#  Error envelope
# ──────────────────────────────────────────────

class ErrorResponse(BaseModel):
    status: str = "error"
    message: str
    code: int
