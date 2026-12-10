// components/ChatPanel.tsx
import { useCallback, useEffect, useRef, useState } from "react";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import {
  Send,
  RotateCcw,
  ChevronDown,
  Zap,
  MessageSquare,
  Trash2,
} from "lucide-react";
import toast from "react-hot-toast";
import { MessageBubble } from "./MessageBubble";
import { sendQuery, fetchConversations, deleteConversation } from "@/lib/api";
import { useUiStore } from "@/stores/uiStore";
import { ApiError } from "@/lib/api";
import type { ChatMessage } from "@/lib/types";

let _msgIdCounter = 0;
const newId = () => `msg-${++_msgIdCounter}`;

export function ChatPanel() {
  const {
    chatMessages,
    addChatMessage,
    updateLastAssistantMessage,
    clearChat,
    activeConversationId,
    setActiveConversation,
  } = useUiStore();

  const [input, setInput] = useState("");
  const [includeLiveData, setIncludeLiveData] = useState(true);
  const [isLoading, setIsLoading] = useState(false);
  const [showScrollBtn, setShowScrollBtn] = useState(false);
  const [showHistory, setShowHistory] = useState(false);

  const bottomRef = useRef<HTMLDivElement>(null);
  const scrollRef = useRef<HTMLDivElement>(null);
  const textareaRef = useRef<HTMLTextAreaElement>(null);
  const qc = useQueryClient();

  const { data: convList } = useQuery({
    queryKey: ["conversations"],
    queryFn: () => fetchConversations(10, 0),
    refetchInterval: 30_000,
  });

  // Auto-scroll to bottom
  const scrollToBottom = useCallback(() => {
    bottomRef.current?.scrollIntoView({ behavior: "smooth" });
  }, []);

  // Detect scroll position to show/hide scroll button
  const handleScroll = () => {
    const el = scrollRef.current;
    if (!el) return;
    const distFromBottom = el.scrollHeight - el.scrollTop - el.clientHeight;
    setShowScrollBtn(distFromBottom > 200);
  };

  // Scroll whenever messages change
  useEffect(() => {
    if (!showScrollBtn) scrollToBottom();
  }, [chatMessages, showScrollBtn, scrollToBottom]);

  const handleSend = async () => {
    const trimmed = input.trim();
    if (!trimmed || isLoading) return;

    setInput("");
    setIsLoading(true);

    const userMsg: ChatMessage = {
      id: newId(),
      role: "user",
      content: trimmed,
      timestamp: new Date(),
    };
    addChatMessage(userMsg);

    // Placeholder assistant message
    const assistantMsgId = newId();
    const placeholderMsg: ChatMessage = {
      id: assistantMsgId,
      role: "assistant",
      content: "",
      timestamp: new Date(),
      isLoading: true,
    };
    addChatMessage(placeholderMsg);
    scrollToBottom();

    try {
      const res = await sendQuery(trimmed, includeLiveData, activeConversationId ?? undefined);
      setActiveConversation(res.conversation_id);
      updateLastAssistantMessage({
        content: res.answer,
        sources: res.sources,
        latency_ms: res.local_latency_ms ?? undefined,
        rewritten_query: res.rewritten_query,
        guardrail: res.guardrail,
        query: trimmed,
        isLoading: false,
        timestamp: new Date(),
      });
      qc.invalidateQueries({ queryKey: ["conversations"] });
      qc.invalidateQueries({ queryKey: ["stats"] });
    } catch (err) {
      const msg =
        err instanceof ApiError
          ? err.message
          : "An unexpected error occurred. Is the RAG backend running?";
      toast.error(msg, { duration: 5000 });
      updateLastAssistantMessage({
        content: `⚠ ${msg}`,
        isLoading: false,
      });
    } finally {
      setIsLoading(false);
      textareaRef.current?.focus();
    }
  };

  const handleKeyDown = (e: React.KeyboardEvent<HTMLTextAreaElement>) => {
    if (e.key === "Enter" && !e.shiftKey) {
      e.preventDefault();
      handleSend();
    }
  };

  const handleNewChat = () => {
    clearChat();
    toast.success("New conversation started");
  };

  const loadConversation = async (id: string) => {
    const { fetchConversation } = await import("@/lib/api");
    try {
      const detail = await fetchConversation(id);
      clearChat();
      setActiveConversation(id);
      detail.messages.forEach((m) => {
        addChatMessage({
          id: newId(),
          role: m.role,
          content: m.content,
          sources: (m.sources ?? []) as ChatMessage["sources"],
          latency_ms: m.latency_ms ?? undefined,
          timestamp: new Date(m.timestamp),
        });
      });
      setShowHistory(false);
    } catch {
      toast.error("Failed to load conversation");
    }
  };

  const handleDeleteConversation = async (id: string) => {
    try {
      await deleteConversation(id);
      qc.invalidateQueries({ queryKey: ["conversations"] });
      if (activeConversationId === id) clearChat();
      toast.success("Conversation deleted");
    } catch {
      toast.error("Failed to delete conversation");
    }
  };

  return (
    <div className="flex flex-col h-full min-h-0">
      {/* Chat toolbar */}
      <div className="flex items-center justify-between px-4 py-2 border-b border-border shrink-0">
        <div className="flex items-center gap-2">
          <MessageSquare size={14} className="text-text-muted" />
          <span className="text-xs text-text-secondary font-medium">
            {activeConversationId ? (
              <span className="mono">{activeConversationId.slice(0, 16)}…</span>
            ) : (
              "New conversation"
            )}
          </span>
        </div>
        <div className="flex items-center gap-1">
          {/* History dropdown */}
          <div className="relative">
            <button
              onClick={() => setShowHistory((o) => !o)}
              className="flex items-center gap-1 text-xs px-2 py-1 rounded text-text-muted hover:text-text-secondary hover:bg-surface-3 transition-colors"
              aria-label="Previous conversations"
            >
              History <ChevronDown size={11} />
            </button>
            {showHistory && convList && (
              <div className="absolute right-0 top-full mt-1 w-64 bg-surface-2 border border-border rounded-lg shadow-xl z-30 py-1 animate-fade-in">
                {convList.conversations.length === 0 ? (
                  <p className="text-xs text-text-muted px-3 py-2">No conversations yet</p>
                ) : (
                  convList.conversations.map((c) => (
                    <div
                      key={c.conversation_id}
                      className="flex items-center justify-between px-3 py-2 hover:bg-surface-3 group cursor-pointer"
                    >
                      <button
                        className="flex-1 text-left"
                        onClick={() => loadConversation(c.conversation_id)}
                        aria-label={`Load conversation ${c.conversation_id}`}
                      >
                        <div className="text-xs text-text-primary mono truncate">
                          {c.conversation_id.slice(0, 18)}…
                        </div>
                        <div className="text-[10px] text-text-muted">
                          {c.message_count} msgs ·{" "}
                          {new Date(c.last_message_at).toLocaleDateString()}
                        </div>
                      </button>
                      <button
                        onClick={(e) => {
                          e.stopPropagation();
                          handleDeleteConversation(c.conversation_id);
                        }}
                        className="p-1 rounded text-text-muted hover:text-danger opacity-0 group-hover:opacity-100 transition-all"
                        aria-label="Delete conversation"
                      >
                        <Trash2 size={11} />
                      </button>
                    </div>
                  ))
                )}
              </div>
            )}
          </div>

          <button
            onClick={handleNewChat}
            className="flex items-center gap-1 text-xs px-2 py-1 rounded text-text-muted hover:text-text-secondary hover:bg-surface-3 transition-colors"
            aria-label="Start new chat"
          >
            <RotateCcw size={11} /> New
          </button>
        </div>
      </div>

      {/* Messages area */}
      <div
        ref={scrollRef}
        onScroll={handleScroll}
        className="flex-1 overflow-y-auto px-4 py-4 space-y-4 min-h-0"
      >
        {chatMessages.length === 0 && (
          <div className="flex flex-col items-center justify-center h-full gap-3 text-center opacity-60">
            <span className="text-4xl">◈</span>
            <p className="text-sm text-text-secondary font-medium">Financial RAG Console</p>
            <p className="text-xs text-text-muted max-w-xs">
              Ask about documents you've ingested — earnings reports, SEC filings, financial models.
            </p>
          </div>
        )}
        {chatMessages.map((msg) => (
          <MessageBubble key={msg.id} message={msg} />
        ))}
        <div ref={bottomRef} />
      </div>

      {/* Scroll-to-bottom FAB */}
      {showScrollBtn && (
        <button
          onClick={scrollToBottom}
          className="absolute bottom-24 right-6 w-8 h-8 rounded-full bg-accent hover:bg-accent-hover flex items-center justify-center text-white shadow-lg transition-colors animate-fade-in z-20"
          aria-label="Scroll to newest message"
        >
          <ChevronDown size={14} />
        </button>
      )}

      {/* Input area */}
      <div className="shrink-0 border-t border-border bg-surface-1 px-4 py-3">
        {/* Live data toggle */}
        <div className="flex items-center gap-2 mb-2">
          <button
            role="switch"
            aria-checked={includeLiveData}
            aria-label="Include live Alpha Vantage market data"
            onClick={() => setIncludeLiveData((v) => !v)}
            className={`relative inline-flex w-8 h-4 rounded-full transition-colors ${
              includeLiveData ? "bg-warning" : "bg-surface-4"
            }`}
          >
            <span
              className={`absolute top-0.5 left-0.5 w-3 h-3 rounded-full bg-white transition-transform ${
                includeLiveData ? "translate-x-4" : "translate-x-0"
              }`}
            />
          </button>
          <span className="text-xs text-text-muted flex items-center gap-1">
            <Zap size={10} className={includeLiveData ? "text-warning" : "text-text-muted"} />
            Include live market data (Alpha Vantage)
          </span>
        </div>

        <div className="flex gap-2">
          <textarea
            ref={textareaRef}
            value={input}
            onChange={(e) => setInput(e.target.value)}
            onKeyDown={handleKeyDown}
            placeholder="Ask about your documents… (Enter to send, Shift+Enter for newline)"
            rows={2}
            disabled={isLoading}
            aria-label="Chat input"
            className="flex-1 resize-none rounded-lg border border-border bg-surface-3 px-3 py-2 text-sm text-text-primary placeholder:text-text-muted focus:border-accent focus:outline-none transition-colors disabled:opacity-50"
          />
          <button
            onClick={handleSend}
            disabled={!input.trim() || isLoading}
            aria-label="Send message"
            className="w-10 h-full flex items-center justify-center rounded-lg bg-accent hover:bg-accent-hover disabled:bg-surface-3 disabled:text-text-muted text-white transition-colors shrink-0"
          >
            {isLoading ? <span className="spinner w-4 h-4 border-white/30 border-t-white" /> : <Send size={15} />}
          </button>
        </div>
      </div>
    </div>
  );
}
