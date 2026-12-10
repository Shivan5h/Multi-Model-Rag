// components/SourcesChips.tsx
import type { SourceChunk } from "@/lib/types";

const TYPE_COLOR: Record<string, string> = {
  pdf: "bg-violet-900/50 text-violet-300 border-violet-700/40",
  excel: "bg-emerald-900/50 text-emerald-300 border-emerald-700/40",
  csv: "bg-emerald-900/50 text-emerald-300 border-emerald-700/40",
  image: "bg-blue-900/50 text-blue-300 border-blue-700/40",
  text: "bg-slate-800/60 text-slate-300 border-slate-700/40",
};

function typeColor(type: string): string {
  return TYPE_COLOR[type.toLowerCase()] ?? "bg-slate-800/60 text-slate-400 border-slate-600/40";
}

interface Props {
  sources: SourceChunk[];
  open: boolean;
  onToggle: () => void;
}

export function SourcesChips({ sources, open, onToggle }: Props) {
  if (!sources.length) return null;

  return (
    <div className="mt-2">
      <button
        onClick={onToggle}
        className="text-xs text-text-muted hover:text-text-secondary flex items-center gap-1 transition-colors"
        aria-expanded={open}
        aria-label={`${open ? "Collapse" : "Expand"} sources (${sources.length})`}
      >
        <span className="text-[10px]">{open ? "▾" : "▸"}</span>
        {sources.length} source{sources.length > 1 ? "s" : ""}
      </button>

      {open && (
        <div className="flex flex-wrap gap-1.5 mt-2 animate-fade-in">
          {sources.map((s) => (
            <span
              key={s.chunk_id}
              className={`inline-flex items-center gap-1.5 px-2 py-0.5 text-[10px] rounded border mono ${typeColor(s.source_type)}`}
              title={`chunk: ${s.chunk_id}`}
            >
              <span className="opacity-60">{s.source_type}</span>
              <span className="opacity-40">·</span>
              <span>{(s.score * 100).toFixed(0)}%</span>
            </span>
          ))}
        </div>
      )}
    </div>
  );
}
