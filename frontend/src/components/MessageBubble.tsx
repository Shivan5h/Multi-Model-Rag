// components/MessageBubble.tsx
import { useState } from "react";
import ReactMarkdown from "react-markdown";
import { Copy, Check, AlertTriangle, ShieldCheck, ChevronDown, ChevronUp, Activity } from "lucide-react";
import { SourcesChips } from "./SourcesChips";
import type { ChatMessage, EvalResponse } from "@/lib/types";
import { evaluateQuery } from "@/lib/api";
import { useUiStore } from "@/stores/uiStore";

interface Props {
  message: ChatMessage;
}

export function MessageBubble({ message }: Props) {
  const [copied, setCopied] = useState(false);
  const [sourcesOpen, setSourcesOpen] = useState(false);
  const [evalOpen, setEvalOpen] = useState(false);
  const [isEvaluating, setIsEvaluating] = useState(false);
  const [evalError, setEvalError] = useState<string | null>(null);

  const { updateChatMessage } = useUiStore();
  const isUser = message.role === "user";

  const handleCopy = async () => {
    await navigator.clipboard.writeText(message.content);
    setCopied(true);
    setTimeout(() => setCopied(false), 2000);
  };

  const handleRunEval = async () => {
    if (isEvaluating || message.isLoading) return;
    setIsEvaluating(true);
    setEvalError(null);
    try {
      const contexts = message.sources?.map((s) => `[Source ${s.source_type} / ${s.chunk_id}]`) ?? [];
      const res: EvalResponse = await evaluateQuery({
        query: message.query || message.rewritten_query || "Financial Query",
        answer: message.content,
        contexts,
      });
      updateChatMessage(message.id, { eval: res });
      setEvalOpen(true);
    } catch (err: unknown) {
      const msg = err instanceof Error ? err.message : "Evaluation failed";
      setEvalError(msg);
    } finally {
      setIsEvaluating(false);
    }
  };

  if (isUser) {
    return (
      <div className="flex justify-end animate-slide-up">
        <div className="max-w-[75%] px-4 py-2.5 rounded-2xl rounded-tr-sm bg-accent/20 border border-accent/30 text-text-primary text-sm leading-relaxed">
          {message.content}
        </div>
      </div>
    );
  }

  // Assistant bubble
  return (
    <div className="flex gap-3 animate-slide-up">
      {/* Avatar */}
      <div className="shrink-0 w-7 h-7 rounded-full bg-accent/20 border border-accent/30 flex items-center justify-center text-accent text-xs font-semibold mt-0.5">
        ◈
      </div>

      <div className="flex-1 min-w-0">
        {message.isLoading ? (
          <div className="flex items-center gap-2 py-2">
            <span className="spinner" />
            <span className="text-xs text-text-muted">Thinking…</span>
          </div>
        ) : (
          <>
            {/* Rewritten query badge */}
            {message.rewritten_query && (
              <div className="mb-2 text-xs flex items-center gap-1.5 text-text-muted bg-surface-2 border border-border/60 px-2 py-1 rounded-md w-fit">
                <span className="text-accent font-medium">⚡ Expanded search:</span>
                <span className="italic text-text-secondary truncate max-w-md">"{message.rewritten_query}"</span>
              </div>
            )}

            {/* Guardrail Warning Banner */}
            {message.guardrail?.hallucination_warning && (
              <div className="mb-3 p-2.5 rounded-lg bg-warning/10 border border-warning/30 text-warning text-xs flex items-start gap-2">
                <AlertTriangle size={14} className="shrink-0 mt-0.5 text-warning" />
                <div>
                  <p className="font-semibold text-warning">Guardrail Verification Alert</p>
                  <p className="mt-0.5 text-warning/90">{message.guardrail.hallucination_warning}</p>
                </div>
              </div>
            )}

            {/* Message content */}
            <div className="prose-dark text-sm">
              <ReactMarkdown>{message.content}</ReactMarkdown>
            </div>

            {/* Guardrail figures verification badges */}
            {message.guardrail && (message.guardrail.verified_figures.length > 0 || message.guardrail.unverified_figures.length > 0) && (
              <div className="mt-2.5 flex flex-wrap items-center gap-1.5 text-[11px]">
                <span className="text-text-muted font-medium">Guardrail Grounding:</span>
                {message.guardrail.verified_figures.length > 0 && (
                  <span className="px-2 py-0.5 rounded-full bg-success/10 text-success border border-success/30 font-medium">
                    ✓ {message.guardrail.verified_figures.length} verified figures ({Math.round(message.guardrail.grounded_ratio * 100)}%)
                  </span>
                )}
                {message.guardrail.unverified_figures.length > 0 && (
                  <span className="px-2 py-0.5 rounded-full bg-warning/10 text-warning border border-warning/30 font-medium" title={message.guardrail.unverified_figures.join(", ")}>
                    ⚠ {message.guardrail.unverified_figures.length} unverified
                  </span>
                )}
              </div>
            )}

            {/* Footer row */}
            <div className="flex items-center gap-3 mt-2 flex-wrap">
              {/* Latency */}
              {message.latency_ms != null && (
                <span className="mono text-[10px] text-text-muted px-1.5 py-0.5 rounded bg-surface-3 border border-border">
                  {message.latency_ms.toFixed(0)} ms
                </span>
              )}
              {/* Timestamp */}
              <span className="text-[10px] text-text-muted">
                {message.timestamp.toLocaleTimeString([], {
                  hour: "2-digit",
                  minute: "2-digit",
                })}
              </span>
              {/* Copy */}
              <button
                onClick={handleCopy}
                className="p-1 rounded text-text-muted hover:text-text-secondary transition-colors"
                aria-label="Copy answer to clipboard"
                title="Copy"
              >
                {copied ? <Check size={12} className="text-success" /> : <Copy size={12} />}
              </button>

              {/* RAG Evaluate trigger */}
              <button
                onClick={handleRunEval}
                disabled={isEvaluating}
                className="inline-flex items-center gap-1 px-2 py-0.5 text-[10px] font-medium rounded bg-surface-2 border border-border hover:border-accent/40 text-text-muted hover:text-text-primary transition-all disabled:opacity-50"
                title="Evaluate RAG response quality with Groq LLM as a judge"
              >
                {isEvaluating ? (
                  <>
                    <span className="spinner !w-2.5 !h-2.5" />
                    <span>Evaluating…</span>
                  </>
                ) : (
                  <>
                    <ShieldCheck size={11} className={message.eval ? "text-accent" : ""} />
                    <span>{message.eval ? "Re-evaluate RAG" : "Evaluate RAG"}</span>
                  </>
                )}
              </button>
            </div>

            {/* Evaluation Error */}
            {evalError && (
              <div className="mt-2 text-xs text-danger bg-danger/10 border border-danger/30 rounded px-2.5 py-1.5">
                Evaluation error: {evalError}
              </div>
            )}

            {/* Evaluation Result Card */}
            {message.eval && (
              <div className="mt-3 p-3 rounded-xl bg-surface-2 border border-border/80 text-xs">
                <button
                  onClick={() => setEvalOpen((o) => !o)}
                  className="w-full flex items-center justify-between text-text-secondary hover:text-text-primary transition-colors"
                >
                  <div className="flex items-center gap-1.5 font-semibold text-text-primary">
                    <Activity size={13} className="text-accent" />
                    <span>RAG Quality Evaluation (Groq LLM Judge)</span>
                  </div>
                  {evalOpen ? <ChevronUp size={13} /> : <ChevronDown size={13} />}
                </button>

                {evalOpen && (
                  <div className="mt-2.5 pt-2.5 border-t border-border/50 space-y-2.5 animate-fade-in">
                    {/* Metrics grid */}
                    <div className="grid grid-cols-3 gap-2">
                      {/* Faithfulness */}
                      <div className="p-2 rounded-lg bg-surface-3 border border-border/60">
                        <div className="text-[10px] text-text-muted uppercase tracking-wider font-semibold">Faithfulness</div>
                        <div className="text-sm font-bold text-text-primary mt-0.5">
                          {Math.round(message.eval.faithfulness * 100)}%
                        </div>
                        <div className="w-full bg-surface-0 rounded-full h-1 mt-1.5 overflow-hidden">
                          <div
                            className="h-full rounded-full transition-all duration-500"
                            style={{
                              width: `${Math.round(message.eval.faithfulness * 100)}%`,
                              backgroundColor: message.eval.faithfulness >= 0.8 ? '#22c55e' : message.eval.faithfulness >= 0.6 ? '#eab308' : '#ef4444',
                            }}
                          />
                        </div>
                      </div>

                      {/* Context Relevance */}
                      <div className="p-2 rounded-lg bg-surface-3 border border-border/60">
                        <div className="text-[10px] text-text-muted uppercase tracking-wider font-semibold">Context Rel.</div>
                        <div className="text-sm font-bold text-text-primary mt-0.5">
                          {Math.round(message.eval.context_relevance * 100)}%
                        </div>
                        <div className="w-full bg-surface-0 rounded-full h-1 mt-1.5 overflow-hidden">
                          <div
                            className="h-full rounded-full transition-all duration-500"
                            style={{
                              width: `${Math.round(message.eval.context_relevance * 100)}%`,
                              backgroundColor: message.eval.context_relevance >= 0.8 ? '#22c55e' : message.eval.context_relevance >= 0.6 ? '#eab308' : '#ef4444',
                            }}
                          />
                        </div>
                      </div>

                      {/* Answer Relevance */}
                      <div className="p-2 rounded-lg bg-surface-3 border border-border/60">
                        <div className="text-[10px] text-text-muted uppercase tracking-wider font-semibold">Answer Rel.</div>
                        <div className="text-sm font-bold text-text-primary mt-0.5">
                          {Math.round(message.eval.answer_relevance * 100)}%
                        </div>
                        <div className="w-full bg-surface-0 rounded-full h-1 mt-1.5 overflow-hidden">
                          <div
                            className="h-full rounded-full transition-all duration-500"
                            style={{
                              width: `${Math.round(message.eval.answer_relevance * 100)}%`,
                              backgroundColor: message.eval.answer_relevance >= 0.8 ? '#22c55e' : message.eval.answer_relevance >= 0.6 ? '#eab308' : '#ef4444',
                            }}
                          />
                        </div>
                      </div>
                    </div>

                    {/* Judge reasoning */}
                    {message.eval.reasoning && (
                      <div className="p-2 rounded-lg bg-surface-3/60 border border-border/40 text-[11px] leading-relaxed text-text-secondary">
                        <span className="font-semibold text-text-muted">Judge Reasoning: </span>
                        {message.eval.reasoning}
                      </div>
                    )}
                  </div>
                )}
              </div>
            )}

            {/* Sources */}
            {message.sources && message.sources.length > 0 && (
              <SourcesChips
                sources={message.sources}
                open={sourcesOpen}
                onToggle={() => setSourcesOpen((o) => !o)}
              />
            )}
          </>
        )}
      </div>
    </div>
  );
}
