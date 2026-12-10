// lib/api.ts — Typed fetch wrapper for all backend API calls.
/// <reference types="vite/client" />
import type {
  ConfigResponse,
  ConversationDetail,
  ConversationListResponse,
  EvalRequest,
  EvalResponse,
  HealthResponse,
  IngestResponse,
  LogsResponse,
  QueryResponse,
  StatsResponse,
  TestConnectionResponse,
} from "./types";

// In dev, Vite proxies /api → http://localhost:8000 (see vite.config.ts).
// In a production build served standalone, set VITE_API_BASE to the backend origin.
const BASE = import.meta.env.VITE_API_BASE ?? "";

class ApiError extends Error {
  constructor(
    public status: number,
    message: string,
    public body?: unknown,
  ) {
    super(message);
    this.name = "ApiError";
  }
}

function extractErrorMsg(body: unknown, fallback: string): string {
  if (typeof body === "object" && body !== null) {
    const obj = body as Record<string, unknown>;
    if (obj.detail) {
      if (typeof obj.detail === "object" && obj.detail !== null) {
        const d = obj.detail as Record<string, unknown>;
        return String(d.message || d.detail || JSON.stringify(d));
      }
      return String(obj.detail);
    }
    if (obj.message) return String(obj.message);
  }
  if (typeof body === "string" && body.trim()) return body;
  return fallback;
}

async function req<T>(
  path: string,
  options: RequestInit = {},
): Promise<T> {
  const res = await fetch(`${BASE}${path}`, {
    headers: { "Content-Type": "application/json", ...options.headers },
    ...options,
  });

  if (!res.ok) {
    let body: unknown;
    try { body = await res.json(); } catch { body = await res.text(); }
    const msg = extractErrorMsg(body, `HTTP ${res.status}`);
    throw new ApiError(res.status, msg, body);
  }
  return res.json() as Promise<T>;
}

// ── Health ─────────────────────────────────────────────────────────────────
export const fetchHealth = (): Promise<HealthResponse> =>
  req<HealthResponse>("/api/health");

// ── Config ─────────────────────────────────────────────────────────────────
export const fetchConfig = (): Promise<ConfigResponse> =>
  req<ConfigResponse>("/api/config");

export const updateConfig = (rag_base_url: string): Promise<ConfigResponse> =>
  req<ConfigResponse>("/api/config", {
    method: "POST",
    body: JSON.stringify({ rag_base_url }),
  });

// ── Test Connection ─────────────────────────────────────────────────────────
export const testConnection = (): Promise<TestConnectionResponse> =>
  req<TestConnectionResponse>("/api/test-connection");

// ── Ingest ─────────────────────────────────────────────────────────────────
export async function ingestFile(
  file: File,
  signal: AbortSignal,
  onProgress?: (pct: number) => void,
): Promise<IngestResponse> {
  // Use XMLHttpRequest to support upload progress events
  return new Promise((resolve, reject) => {
    const xhr = new XMLHttpRequest();
    const form = new FormData();
    form.append("file", file);
    const ext = file.name.split(".").pop()?.toLowerCase();
    if (ext) form.append("type", ext);

    xhr.open("POST", `${BASE}/api/ingest`);

    xhr.upload.addEventListener("progress", (e) => {
      if (e.lengthComputable && onProgress) {
        onProgress(Math.round((e.loaded / e.total) * 100));
      }
    });

    xhr.addEventListener("load", () => {
      if (xhr.status >= 200 && xhr.status < 300) {
        try {
          resolve(JSON.parse(xhr.responseText) as IngestResponse);
        } catch {
          reject(new ApiError(xhr.status, "Invalid JSON response"));
        }
      } else {
        let body: unknown = undefined;
        try { body = JSON.parse(xhr.responseText); } catch { body = xhr.responseText; }
        const msg = extractErrorMsg(body, `HTTP ${xhr.status}`);
        reject(new ApiError(xhr.status, msg, body));
      }
    });

    xhr.addEventListener("error", () => reject(new ApiError(0, "Network error")));
    xhr.addEventListener("abort", () => reject(new DOMException("Aborted", "AbortError")));

    signal.addEventListener("abort", () => xhr.abort());
    xhr.send(form);
  });
}

export const ingestText = (source_type: string, content: string): Promise<IngestResponse> =>
  req<IngestResponse>("/api/ingest-text", {
    method: "POST",
    body: JSON.stringify({ source_type, content }),
  });

// ── Query ─────────────────────────────────────────────────────────────────
export const sendQuery = (
  query: string,
  include_live_data: boolean,
  conversation_id?: string,
): Promise<QueryResponse> =>
  req<QueryResponse>("/api/query", {
    method: "POST",
    body: JSON.stringify({ query, include_live_data, conversation_id }),
  });

export const evaluateQuery = (data: EvalRequest): Promise<EvalResponse> =>
  req<EvalResponse>("/api/eval", {
    method: "POST",
    body: JSON.stringify(data),
  });

// ── Conversations ──────────────────────────────────────────────────────────
export const fetchConversations = (
  limit = 20,
  offset = 0,
): Promise<ConversationListResponse> =>
  req<ConversationListResponse>(`/api/conversations?limit=${limit}&offset=${offset}`);

export const fetchConversation = (id: string): Promise<ConversationDetail> =>
  req<ConversationDetail>(`/api/conversations/${id}`);

export const deleteConversation = (id: string): Promise<void> =>
  req<void>(`/api/conversations/${id}`, { method: "DELETE" });

// ── Stats ─────────────────────────────────────────────────────────────────
export const fetchStats = (): Promise<StatsResponse> =>
  req<StatsResponse>("/api/stats");

// ── Logs ──────────────────────────────────────────────────────────────────
export const fetchLogs = (lines = 100): Promise<LogsResponse> =>
  req<LogsResponse>(`/api/logs?lines=${lines}`);

export { ApiError };
