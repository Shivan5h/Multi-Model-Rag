// lib/types.ts — All shared TypeScript types, matching the backend API contract.

// ── Health ──────────────────────────────────────────────────────────────────
export interface HealthResponse {
  local_status: string;
  rag_status: string;
  rag_reachable: boolean;
  rag_detail?: Record<string, unknown>;
  error?: string;
}

// ── Config ──────────────────────────────────────────────────────────────────
export interface ConfigResponse {
  rag_base_url_masked: string;
  request_timeout: number;
  max_retries: number;
  max_file_size_mb: number;
}

// ── Test Connection ──────────────────────────────────────────────────────────
export interface TestConnectionResponse {
  reachable: boolean;
  latency_ms?: number;
  error?: string;
}

// ── Ingest ──────────────────────────────────────────────────────────────────
export interface IngestResponse {
  status: string;
  chunks_ingested?: number;
  source_type?: string;
  total_chunks?: number;
  message?: string;
  source_filename?: string;
  latency_ms?: number;
}

// ── Query ──────────────────────────────────────────────────────────────────
export interface SourceChunk {
  chunk_id: string;
  source_type: string;
  score: number;
}

export interface GuardrailResult {
  grounded_ratio: number;
  verified_figures: string[];
  unverified_figures: string[];
  hallucination_warning?: string;
}

export interface EvalRequest {
  query: string;
  answer: string;
  contexts: string[];
}

export interface EvalResponse {
  faithfulness: number;
  context_relevance: number;
  answer_relevance: number;
  reasoning: string;
  status: string;
}

export interface QueryResponse {
  answer: string;
  sources: SourceChunk[];
  latency?: number;
  status: "success" | "no_results" | "error";
  rewritten_query?: string;
  guardrail?: GuardrailResult;
  conversation_id: string;
  local_latency_ms?: number;
}

// ── Conversations ──────────────────────────────────────────────────────────
export interface ConversationSummary {
  conversation_id: string;
  message_count: number;
  created_at: string;
  last_message_at: string;
}

export interface ConversationMessage {
  id: number;
  role: "user" | "assistant";
  content: string;
  sources?: SourceChunk[];
  latency_ms?: number;
  timestamp: string;
}

export interface ConversationDetail {
  conversation_id: string;
  messages: ConversationMessage[];
  created_at: string;
}

export interface ConversationListResponse {
  conversations: ConversationSummary[];
  total: number;
  limit: number;
  offset: number;
}

// ── Stats ──────────────────────────────────────────────────────────────────
export interface RagStats {
  total_queries: number;
  total_documents: number;
  total_chunks: number;
  started_at?: string;
}

export interface LocalStats {
  total_queries_today: number;
  avg_latency_ms?: number;
  error_count_today: number;
}

export interface StatsResponse {
  rag?: RagStats;
  local: LocalStats;
  rag_reachable: boolean;
}

// ── Logs ──────────────────────────────────────────────────────────────────
export interface LogsResponse {
  lines: string[];
  total_returned: number;
}

// ── UI-only types ──────────────────────────────────────────────────────────

export type ConnectionStatus = "healthy" | "degraded" | "offline" | "loading";

export type FileUploadStatus = "queued" | "uploading" | "done" | "error";

export interface FileUploadEntry {
  id: string;
  file: File;
  status: FileUploadStatus;
  progress: number; // 0–100
  result?: IngestResponse;
  error?: string;
  abortController?: AbortController;
}

// ── Chat messages (UI) ────────────────────────────────────────────────────
export interface ChatMessage {
  id: string;
  role: "user" | "assistant";
  content: string;
  sources?: SourceChunk[];
  latency_ms?: number;
  timestamp: Date;
  isLoading?: boolean;
  rewritten_query?: string;
  guardrail?: GuardrailResult;
  eval?: EvalResponse;
  query?: string;
}
