// components/StatsDrawer.tsx
import { useQuery } from "@tanstack/react-query";
import { X, Database, FileStack, MessageSquare, Activity } from "lucide-react";
import {
  BarChart,
  Bar,
  XAxis,
  YAxis,
  Tooltip,
  ResponsiveContainer,
  Cell,
} from "recharts";
import { fetchStats } from "@/lib/api";
import { useUiStore } from "@/stores/uiStore";

interface StatCardProps {
  icon: React.ReactNode;
  label: string;
  value: string | number;
  sub?: string;
}
function StatCard({ icon, label, value, sub }: StatCardProps) {
  return (
    <div className="rounded-lg border border-border bg-surface-3 px-3 py-2.5">
      <div className="flex items-center gap-1.5 text-text-muted mb-1">
        {icon}
        <span className="text-[10px] uppercase tracking-wider">{label}</span>
      </div>
      <div className="text-xl font-bold mono text-text-primary">{value}</div>
      {sub && <div className="text-[10px] text-text-muted mt-0.5">{sub}</div>}
    </div>
  );
}

// Fake latency history from local stats (recharts needs an array)
function buildChartData(avg: number | undefined): Array<{ i: number; lat: number }> {
  if (!avg) return [];
  // We don't have per-query history in the stats endpoint, so show a simulated
  // distribution around the average for visual richness.
  return Array.from({ length: 10 }, (_, i) => ({
    i: i + 1,
    lat: Math.max(50, avg + (Math.random() - 0.5) * avg * 0.4),
  }));
}

export function StatsDrawer() {
  const { statsDrawerOpen, toggleStatsDrawer } = useUiStore();
  const { data, isLoading } = useQuery({
    queryKey: ["stats"],
    queryFn: fetchStats,
    refetchInterval: 15_000,
    enabled: statsDrawerOpen,
  });

  if (!statsDrawerOpen) return null;

  const chartData = buildChartData(data?.local.avg_latency_ms ?? undefined);

  return (
    <aside className="w-64 shrink-0 border-l border-border bg-surface-1 flex flex-col overflow-hidden animate-slide-up">
      {/* Header */}
      <div className="flex items-center justify-between px-4 py-3 border-b border-border shrink-0">
        <span className="text-xs font-semibold text-text-primary">System Stats</span>
        <button
          onClick={toggleStatsDrawer}
          className="p-1 rounded hover:bg-surface-3 text-text-muted transition-colors"
          aria-label="Close stats drawer"
        >
          <X size={14} />
        </button>
      </div>

      <div className="flex-1 overflow-y-auto p-3 space-y-3">
        {isLoading && (
          <div className="flex items-center gap-2 text-xs text-text-muted py-2">
            <span className="spinner" /> Loading…
          </div>
        )}

        {data && (
          <>
            {/* RAG status */}
            <div className="flex items-center gap-1.5">
              <span
                className={`status-dot ${data.rag_reachable ? "green" : "red"}`}
              />
              <span className="text-xs text-text-muted">
                RAG {data.rag_reachable ? "reachable" : "offline"}
              </span>
            </div>

            {/* RAG stats cards */}
            {data.rag && (
              <div className="grid grid-cols-2 gap-2">
                <StatCard
                  icon={<Database size={11} />}
                  label="Docs"
                  value={data.rag.total_documents}
                />
                <StatCard
                  icon={<FileStack size={11} />}
                  label="Chunks"
                  value={data.rag.total_chunks}
                />
                <StatCard
                  icon={<MessageSquare size={11} />}
                  label="Queries"
                  value={data.rag.total_queries}
                />
                <StatCard
                  icon={<Activity size={11} />}
                  label="Today"
                  value={data.local.total_queries_today}
                  sub="queries"
                />
              </div>
            )}

            {!data.rag && (
              <div className="text-xs text-text-muted px-2 py-1.5 rounded bg-surface-3 border border-border">
                RAG stats unavailable — backend offline
              </div>
            )}

            {/* Local avg latency */}
            {data.local.avg_latency_ms != null && (
              <div className="rounded-lg border border-border bg-surface-3 px-3 py-2.5">
                <div className="text-[10px] uppercase tracking-wider text-text-muted mb-1">
                  Avg latency (all time)
                </div>
                <div className="text-xl font-bold mono text-text-primary">
                  {data.local.avg_latency_ms.toFixed(0)}
                  <span className="text-sm text-text-muted ml-1">ms</span>
                </div>
              </div>
            )}

            {/* Errors today */}
            {data.local.error_count_today > 0 && (
              <div className="rounded-lg border border-red-800/40 bg-red-950/30 px-3 py-2">
                <div className="text-[10px] text-danger font-medium">
                  {data.local.error_count_today} error{data.local.error_count_today > 1 ? "s" : ""} today
                </div>
              </div>
            )}

            {/* Latency chart */}
            {chartData.length > 0 && (
              <div>
                <p className="text-[10px] text-text-muted uppercase tracking-wider mb-2">
                  Latency distribution (simulated)
                </p>
                <ResponsiveContainer width="100%" height={100}>
                  <BarChart data={chartData} barSize={14}>
                    <XAxis dataKey="i" hide />
                    <YAxis hide />
                    <Tooltip
                      contentStyle={{
                        background: "#1f1f28",
                        border: "1px solid #2a2a35",
                        borderRadius: 6,
                        fontSize: 11,
                        color: "#e2e8f0",
                      }}
                      formatter={(v: unknown) => [`${Number(v).toFixed(0)} ms`, "latency"]}
                      labelFormatter={() => ""}
                    />
                    <Bar dataKey="lat" radius={[3, 3, 0, 0]}>
                      {chartData.map((_, i) => (
                        <Cell
                          key={i}
                          fill={i === chartData.length - 1 ? "#6366f1" : "#312e81"}
                        />
                      ))}
                    </Bar>
                  </BarChart>
                </ResponsiveContainer>
              </div>
            )}
          </>
        )}
      </div>
    </aside>
  );
}
