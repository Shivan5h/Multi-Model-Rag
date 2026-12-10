// components/LogPanel.tsx
import { useQuery } from "@tanstack/react-query";
import { useEffect, useRef } from "react";
import { ChevronDown, ChevronUp, RefreshCw, Terminal } from "lucide-react";
import { fetchLogs } from "@/lib/api";
import { useUiStore } from "@/stores/uiStore";

function colorLine(line: string): string {
  if (line.includes("| ERROR   ")) return "text-red-400";
  if (line.includes("| WARNING ")) return "text-amber-400";
  if (line.includes("| INFO    ")) return "text-blue-400";
  return "text-text-muted";
}

export function LogPanel() {
  const { logPanelOpen, toggleLogPanel } = useUiStore();
  const bottomRef = useRef<HTMLDivElement>(null);

  const { data, refetch, isLoading } = useQuery({
    queryKey: ["logs"],
    queryFn: () => fetchLogs(100),
    enabled: logPanelOpen,
    refetchInterval: logPanelOpen ? 10_000 : false,
  });

  useEffect(() => {
    if (logPanelOpen) {
      bottomRef.current?.scrollIntoView({ behavior: "instant" });
    }
  }, [logPanelOpen, data]);

  return (
    <div
      className="border-t border-border bg-surface-0 shrink-0 transition-all"
      style={{ height: logPanelOpen ? "180px" : "36px" }}
    >
      {/* Panel header */}
      <div className="flex items-center justify-between px-4 h-9 cursor-pointer select-none" onClick={toggleLogPanel}>
        <div className="flex items-center gap-2 text-text-muted">
          <Terminal size={13} />
          <span className="text-xs font-medium">Application Logs</span>
          {data && (
            <span className="text-[10px] text-text-muted">({data.total_returned} lines)</span>
          )}
        </div>
        <div className="flex items-center gap-2">
          {logPanelOpen && (
            <button
              onClick={(e) => { e.stopPropagation(); refetch(); }}
              className="p-1 rounded hover:bg-surface-3 transition-colors text-text-muted hover:text-text-secondary"
              aria-label="Refresh logs"
            >
              <RefreshCw size={11} className={isLoading ? "animate-spin" : ""} />
            </button>
          )}
          {logPanelOpen ? <ChevronDown size={12} className="text-text-muted" /> : <ChevronUp size={12} className="text-text-muted" />}
        </div>
      </div>

      {/* Log content */}
      {logPanelOpen && (
        <div className="h-[144px] overflow-y-auto px-4 pb-2">
          {isLoading && (
            <div className="flex items-center gap-2 text-xs text-text-muted py-2">
              <span className="spinner w-3 h-3" /> Loading logs…
            </div>
          )}
          {data?.lines.map((line, i) => (
            <div key={i} className={`mono text-[10px] leading-5 whitespace-pre ${colorLine(line)}`}>
              {line || " "}
            </div>
          ))}
          <div ref={bottomRef} />
        </div>
      )}
    </div>
  );
}
