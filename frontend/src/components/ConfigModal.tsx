// components/ConfigModal.tsx
import { useState } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { X, Plug, Save, AlertCircle, CheckCircle } from "lucide-react";
import { fetchConfig, testConnection, updateConfig } from "@/lib/api";
import { useUiStore } from "@/stores/uiStore";
import toast from "react-hot-toast";

export function ConfigModal() {
  const { configModalOpen, closeConfigModal, setConnectionStatus } = useUiStore();
  const qc = useQueryClient();

  const { data: config } = useQuery({
    queryKey: ["config"],
    queryFn: fetchConfig,
    enabled: configModalOpen,
  });

  const [url, setUrl] = useState("");
  const [lastSaved, setLastSaved] = useState<Date | null>(null);
  const [testResult, setTestResult] = useState<{
    reachable: boolean;
    latency_ms?: number;
    error?: string;
  } | null>(null);

  const testMut = useMutation({
    mutationFn: testConnection,
    onSuccess: (data) => setTestResult(data),
    onError: () => setTestResult({ reachable: false, error: "Connection test failed" }),
  });

  const saveMut = useMutation({
    mutationFn: () => updateConfig(url.trim()),
    onSuccess: () => {
      toast.success("RAG URL saved successfully");
      setLastSaved(new Date());
      qc.invalidateQueries({ queryKey: ["health"] });
      qc.invalidateQueries({ queryKey: ["config"] });
      setConnectionStatus("loading");
    },
    onError: (e: Error) => toast.error(e.message),
  });

  if (!configModalOpen) return null;

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center p-4"
      style={{ background: "rgba(0,0,0,0.7)", backdropFilter: "blur(4px)" }}
      onClick={(e) => e.target === e.currentTarget && closeConfigModal()}
    >
      <div
        className="w-full max-w-lg rounded-xl border border-border bg-surface-2 shadow-2xl animate-slide-up"
        role="dialog"
        aria-modal="true"
        aria-label="Configure RAG backend"
      >
        {/* Header */}
        <div className="flex items-center justify-between px-5 py-4 border-b border-border">
          <h2 className="text-sm font-semibold text-text-primary">RAG Backend Configuration</h2>
          <button
            onClick={closeConfigModal}
            className="p-1 rounded hover:bg-surface-3 text-text-secondary hover:text-text-primary transition-colors"
            aria-label="Close modal"
          >
            <X size={16} />
          </button>
        </div>

        {/* Body */}
        <div className="p-5 space-y-4">
          {/* Current masked URL */}
          {config && (
            <div className="text-xs text-text-muted">
              Current:{" "}
              <span className="mono text-text-secondary">{config.rag_base_url_masked}</span>
            </div>
          )}

          {/* URL Input */}
          <div>
            <label
              htmlFor="rag-url-input"
              className="block text-xs text-text-secondary mb-1.5 font-medium"
            >
              Colab ngrok URL
            </label>
            <input
              id="rag-url-input"
              type="url"
              value={url}
              onChange={(e) => setUrl(e.target.value)}
              placeholder="https://xxxx-xxxx.ngrok-free.app"
              className="w-full px-3 py-2 rounded-lg border border-border bg-surface-3 text-text-primary text-sm placeholder:text-text-muted focus:border-accent focus:outline-none transition-colors mono"
              aria-describedby="url-hint"
            />
            <p id="url-hint" className="text-xs text-text-muted mt-1">
              Paste the public URL from your Colab notebook. Changes take effect immediately.
            </p>
          </div>

          {/* Test result */}
          {testResult && (
            <div
              className={`flex items-start gap-2 text-xs rounded-lg px-3 py-2.5 ${
                testResult.reachable
                  ? "bg-emerald-950/50 border border-emerald-700/40 text-emerald-400"
                  : "bg-red-950/50 border border-red-700/40 text-red-400"
              }`}
            >
              {testResult.reachable ? (
                <CheckCircle size={13} className="mt-0.5 shrink-0" />
              ) : (
                <AlertCircle size={13} className="mt-0.5 shrink-0" />
              )}
              <span>
                {testResult.reachable
                  ? `Reachable · ${testResult.latency_ms?.toFixed(0)} ms`
                  : testResult.error ?? "Unreachable"}
              </span>
            </div>
          )}

          {/* Config details */}
          {config && (
            <div className="grid grid-cols-3 gap-2 pt-1">
              {[
                ["Timeout", `${config.request_timeout}s`],
                ["Retries", String(config.max_retries)],
                ["Max file", `${config.max_file_size_mb} MB`],
              ].map(([k, v]) => (
                <div key={k} className="rounded-lg bg-surface-3 border border-border px-3 py-2">
                  <div className="text-xs text-text-muted">{k}</div>
                  <div className="text-sm font-semibold mono text-text-primary">{v}</div>
                </div>
              ))}
            </div>
          )}

          {lastSaved && (
            <p className="text-xs text-text-muted">
              Last saved:{" "}
              {lastSaved.toLocaleTimeString([], { hour: "2-digit", minute: "2-digit" })}
            </p>
          )}
        </div>

        {/* Footer */}
        <div className="flex items-center justify-end gap-2 px-5 py-4 border-t border-border">
          <button
            onClick={() => testMut.mutate()}
            disabled={!url.trim() || testMut.isPending}
            className="flex items-center gap-1.5 px-3 py-1.5 text-xs rounded-md border border-border text-text-secondary hover:text-text-primary hover:border-border-strong disabled:opacity-40 disabled:cursor-not-allowed transition-colors"
            aria-label="Test connection to RAG backend"
          >
            {testMut.isPending ? (
              <span className="spinner w-3 h-3" />
            ) : (
              <Plug size={13} />
            )}
            Test connection
          </button>
          <button
            onClick={() => saveMut.mutate()}
            disabled={!url.trim() || saveMut.isPending}
            className="flex items-center gap-1.5 px-4 py-1.5 text-xs rounded-md bg-accent hover:bg-accent-hover text-white font-medium disabled:opacity-40 disabled:cursor-not-allowed transition-colors"
            aria-label="Save RAG URL configuration"
          >
            {saveMut.isPending ? (
              <span className="spinner w-3 h-3 border-white/30 border-t-white" />
            ) : (
              <Save size={13} />
            )}
            Save
          </button>
        </div>
      </div>
    </div>
  );
}
