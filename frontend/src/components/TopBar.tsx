// components/TopBar.tsx
import { useEffect } from "react";
import { useQuery } from "@tanstack/react-query";
import { BarChart2, Settings, PanelLeftClose, PanelLeftOpen } from "lucide-react";
import { fetchHealth } from "@/lib/api";
import { useUiStore } from "@/stores/uiStore";
import type { ConnectionStatus } from "@/lib/types";

function StatusDot({ status }: { status: ConnectionStatus }) {
  const cls =
    status === "healthy"
      ? "green"
      : status === "degraded"
        ? "amber"
        : status === "loading"
          ? "amber animate-pulse"
          : "red";
  return <span className={`status-dot ${cls}`} aria-label={`Connection: ${status}`} />;
}

function statusLabel(status: ConnectionStatus) {
  return status === "healthy"
    ? "Connected"
    : status === "degraded"
      ? "Degraded"
      : status === "loading"
        ? "Connecting…"
        : "Offline";
}

export function TopBar() {
  const { connectionStatus, setConnectionStatus, openConfigModal, toggleStatsDrawer, toggleSidebar, sidebarCollapsed } =
    useUiStore();

  const { data } = useQuery({
    queryKey: ["health"],
    queryFn: fetchHealth,
    refetchInterval: 20_000,
    retry: false,
  });

  // Derive connection status from health data
  useEffect(() => {
    if (!data) return;
    const s: ConnectionStatus =
      data.rag_reachable && data.rag_status === "healthy"
        ? "healthy"
        : data.rag_reachable
          ? "degraded"
          : "offline";
    setConnectionStatus(s);
  }, [data, setConnectionStatus]);

  return (
    <header
      className="flex items-center justify-between px-4 h-12 border-b border-border"
      style={{ background: "#111118" }}
    >
      {/* Left */}
      <div className="flex items-center gap-3">
        <button
          onClick={toggleSidebar}
          className="p-1.5 rounded text-text-secondary hover:text-text-primary hover:bg-surface-3 transition-colors"
          aria-label={sidebarCollapsed ? "Open sidebar" : "Close sidebar"}
        >
          {sidebarCollapsed ? <PanelLeftOpen size={16} /> : <PanelLeftClose size={16} />}
        </button>
        <span className="text-accent text-lg">◈</span>
        <h1 className="text-sm font-semibold text-text-primary tracking-wide">
          Financial RAG Console
        </h1>
      </div>

      {/* Center — connection status */}
      <button
        onClick={openConfigModal}
        className="flex items-center gap-2 px-3 py-1.5 rounded-md border border-border hover:border-border-strong hover:bg-surface-3 transition-all text-xs text-text-secondary"
        title="Click to configure RAG URL"
        aria-label="Configure RAG backend URL"
      >
        <StatusDot status={connectionStatus} />
        <span>{statusLabel(connectionStatus)}</span>
        <span className="text-text-muted hidden sm:inline">· click to configure</span>
      </button>

      {/* Right */}
      <div className="flex items-center gap-1">
        <button
          onClick={toggleStatsDrawer}
          className="p-2 rounded text-text-secondary hover:text-text-primary hover:bg-surface-3 transition-colors"
          aria-label="Toggle stats drawer"
          title="Stats"
        >
          <BarChart2 size={16} />
        </button>
        <button
          onClick={openConfigModal}
          className="p-2 rounded text-text-secondary hover:text-text-primary hover:bg-surface-3 transition-colors"
          aria-label="Open configuration"
          title="Settings"
        >
          <Settings size={16} />
        </button>
      </div>
    </header>
  );
}
