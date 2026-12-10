// App.tsx — Root layout: topbar / sidebar / main / stats drawer / log panel
import { useState } from "react";
import { QueryClientProvider } from "@tanstack/react-query";
import { Toaster } from "react-hot-toast";
import { queryClient } from "@/lib/queryClient";
import { TopBar } from "@/components/TopBar";
import { ConfigModal } from "@/components/ConfigModal";
import { IngestionPanel } from "@/components/IngestionPanel";
import { ChatPanel } from "@/components/ChatPanel";
import { StatsDrawer } from "@/components/StatsDrawer";
import { LogPanel } from "@/components/LogPanel";
import { useUiStore } from "@/stores/uiStore";

function AppLayout() {
  const { sidebarCollapsed } = useUiStore();

  return (
    <div className="flex flex-col h-screen overflow-hidden bg-surface-0">
      {/* Top bar */}
      <TopBar />

      {/* Config modal */}
      <ConfigModal />

      {/* Main content row */}
      <div className="flex flex-1 min-h-0 overflow-hidden">
        {/* Left sidebar — Ingestion panel */}
        {!sidebarCollapsed && (
          <aside className="w-72 shrink-0 border-r border-border bg-surface-1 flex flex-col overflow-hidden">
            <div className="px-4 py-3 border-b border-border shrink-0">
              <h2 className="text-xs font-semibold text-text-secondary uppercase tracking-wider">
                Document Ingestion
              </h2>
            </div>
            <div className="flex-1 overflow-y-auto">
              <IngestionPanel />
            </div>
          </aside>
        )}

        {/* Center — Chat panel */}
        <main className="flex-1 min-w-0 flex flex-col overflow-hidden relative">
          <ChatPanel />
        </main>

        {/* Right — Stats drawer */}
        <StatsDrawer />
      </div>

      {/* Log panel footer */}
      <LogPanel />

      {/* Toast notifications */}
      <Toaster
        position="top-right"
        toastOptions={{
          style: {
            background: "#1f1f28",
            color: "#e2e8f0",
            border: "1px solid #2a2a35",
            borderRadius: "8px",
            fontSize: "13px",
          },
          success: {
            iconTheme: { primary: "#22c55e", secondary: "#0a0a0f" },
          },
          error: {
            iconTheme: { primary: "#ef4444", secondary: "#0a0a0f" },
          },
        }}
      />
    </div>
  );
}

export default function App() {
  return (
    <QueryClientProvider client={queryClient}>
      <AppLayout />
    </QueryClientProvider>
  );
}
