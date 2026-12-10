// components/IngestionPanel.tsx
import { useCallback, useRef, useState } from "react";
import { useQueryClient } from "@tanstack/react-query";
import {
  Upload,
  FileText,
  X,
  CheckCircle,
  AlertCircle,
  FileType,
  Send,
} from "lucide-react";
import toast from "react-hot-toast";
import { ingestFile, ingestText } from "@/lib/api";
import { ApiError } from "@/lib/api";
import type { FileUploadEntry } from "@/lib/types";

const DISALLOWED_MEDIA_EXT = [
  ".mp3", ".wav", ".m4a", ".flac", ".aac", ".ogg", ".wma", ".aiff", ".alac", ".opus",
  ".mp4", ".mkv", ".avi", ".mov", ".wmv", ".flv", ".webm", ".m4v", ".3gp", ".ts", ".mpg", ".mpeg"
];

function formatBytes(b: number): string {
  if (b < 1024) return `${b} B`;
  if (b < 1024 * 1024) return `${(b / 1024).toFixed(1)} KB`;
  return `${(b / (1024 * 1024)).toFixed(1)} MB`;
}

let _idCounter = 0;
const newEntryId = () => `upload-${++_idCounter}`;

export function IngestionPanel() {
  const [entries, setEntries] = useState<FileUploadEntry[]>([]);
  const [isDragOver, setIsDragOver] = useState(false);
  const [textContent, setTextContent] = useState("");
  const [textSourceType, setTextSourceType] = useState("text");
  const [textLoading, setTextLoading] = useState(false);
  const [recentResults, setRecentResults] = useState<string[]>([]);
  const fileInputRef = useRef<HTMLInputElement>(null);
  const qc = useQueryClient();

  const addFiles = (files: FileList | File[]) => {
    const arr = Array.from(files);
    const valid = arr.filter((f) => {
      const ext = "." + (f.name.split(".").pop() ?? "").toLowerCase();
      return !DISALLOWED_MEDIA_EXT.includes(ext);
    });
    if (valid.length < arr.length) {
      toast.error(`${arr.length - valid.length} file(s) skipped (audio & video formats not supported).`);
    }
    const newEntries: FileUploadEntry[] = valid.map((f) => ({
      id: newEntryId(),
      file: f,
      status: "queued",
      progress: 0,
    }));
    setEntries((e) => [...e, ...newEntries]);
  };

  const handleDrop = useCallback(
    (e: React.DragEvent<HTMLDivElement>) => {
      e.preventDefault();
      setIsDragOver(false);
      if (e.dataTransfer.files.length) addFiles(e.dataTransfer.files);
    },
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [],
  );

  const updateEntry = (id: string, partial: Partial<FileUploadEntry>) =>
    setEntries((prev) => prev.map((e) => (e.id === id ? { ...e, ...partial } : e)));

  const removeEntry = (id: string) => {
    setEntries((prev) => {
      const entry = prev.find((e) => e.id === id);
      if (entry?.status === "uploading") {
        entry.abortController?.abort();
      }
      return prev.filter((e) => e.id !== id);
    });
  };

  const uploadSingle = async (entry: FileUploadEntry) => {
    const ac = new AbortController();
    updateEntry(entry.id, { status: "uploading", abortController: ac });

    try {
      const res = await ingestFile(entry.file, ac.signal, (pct) =>
        updateEntry(entry.id, { progress: pct }),
      );
      updateEntry(entry.id, { status: "done", progress: 100, result: res });
      toast.success(`${entry.file.name}: ${res.chunks_ingested ?? 0} chunks ingested`);
      setRecentResults((r) => [
        `✓ ${entry.file.name} → ${res.chunks_ingested ?? "?"} chunks`,
        ...r.slice(0, 4),
      ]);
      qc.invalidateQueries({ queryKey: ["stats"] });
    } catch (err) {
      if (err instanceof DOMException && err.name === "AbortError") {
        updateEntry(entry.id, { status: "queued", progress: 0 });
        return;
      }
      const msg = err instanceof ApiError ? err.message : "Upload failed";
      updateEntry(entry.id, { status: "error", error: msg });
      toast.error(`${entry.file.name}: ${msg}`);
    }
  };

  const uploadAll = async () => {
    const queued = entries.filter((e) => e.status === "queued");
    for (const entry of queued) {
      await uploadSingle(entry);
    }
  };

  const handleIngestText = async () => {
    if (!textContent.trim()) return;
    setTextLoading(true);
    try {
      const res = await ingestText(textSourceType, textContent.trim());
      toast.success(`Text ingested: ${res.chunks_ingested ?? 0} chunks`);
      setRecentResults((r) => [
        `✓ [text/${textSourceType}] → ${res.chunks_ingested ?? "?"} chunks`,
        ...r.slice(0, 4),
      ]);
      setTextContent("");
      qc.invalidateQueries({ queryKey: ["stats"] });
    } catch (err) {
      toast.error(err instanceof ApiError ? err.message : "Text ingestion failed");
    } finally {
      setTextLoading(false);
    }
  };

  return (
    <div className="flex flex-col gap-4 p-4 overflow-y-auto h-full">
      {/* Drop zone */}
      <div
        onDragOver={(e) => { e.preventDefault(); setIsDragOver(true); }}
        onDragLeave={() => setIsDragOver(false)}
        onDrop={handleDrop}
        onClick={() => fileInputRef.current?.click()}
        className={`border-2 border-dashed rounded-xl p-5 cursor-pointer text-center transition-all ${
          isDragOver
            ? "drag-over"
            : "border-border hover:border-border-strong hover:bg-surface-3/30"
        }`}
        aria-label="Drag and drop files here or click to select"
        role="button"
        tabIndex={0}
        onKeyDown={(e) => e.key === "Enter" && fileInputRef.current?.click()}
      >
        <Upload size={20} className="mx-auto mb-2 text-text-muted" />
        <p className="text-xs text-text-secondary font-medium">
          Drop files here or click to browse
        </p>
        <p className="text-[10px] text-text-muted mt-1">
          PDF · DOCX · XLSX · CSV · Images · Code · Text (up to 50 MB, all except audio/video)
        </p>
        <input
          ref={fileInputRef}
          type="file"
          multiple
          className="hidden"
          onChange={(e) => e.target.files && addFiles(e.target.files)}
          aria-label="File input"
        />
      </div>

      {/* File list */}
      {entries.length > 0 && (
        <div className="space-y-2">
          {entries.map((entry) => (
            <div
              key={entry.id}
              className="rounded-lg border border-border bg-surface-2 px-3 py-2"
            >
              <div className="flex items-start gap-2">
                <FileText size={13} className="text-text-muted shrink-0 mt-0.5" />
                <div className="flex-1 min-w-0">
                  <div className="flex items-center justify-between gap-2">
                    <span className="text-xs text-text-primary truncate">{entry.file.name}</span>
                    {entry.status === "queued" && (
                      <button
                        onClick={() => removeEntry(entry.id)}
                        className="p-0.5 rounded text-text-muted hover:text-danger transition-colors shrink-0"
                        aria-label={`Remove ${entry.file.name}`}
                      >
                        <X size={11} />
                      </button>
                    )}
                  </div>
                  <div className="flex items-center gap-2 mt-0.5">
                    <span className="text-[10px] text-text-muted mono">{formatBytes(entry.file.size)}</span>
                    <StatusBadge status={entry.status} />
                    {entry.status === "done" && entry.result && (
                      <span className="text-[10px] text-success mono">
                        {entry.result.chunks_ingested} chunks
                      </span>
                    )}
                    {entry.status === "queued" && (
                      <button
                        onClick={() => uploadSingle(entry)}
                        className="text-[10px] text-accent hover:underline"
                        aria-label={`Upload ${entry.file.name}`}
                      >
                        Upload
                      </button>
                    )}
                  </div>
                  {entry.status === "uploading" && (
                    <div className="mt-1.5 h-1 bg-surface-3 rounded-full overflow-hidden">
                      <div
                        className="h-full bg-accent transition-all duration-300 rounded-full"
                        style={{ width: `${entry.progress}%` }}
                      />
                    </div>
                  )}
                  {entry.status === "error" && (
                    <p className="text-[10px] text-danger mt-0.5">{entry.error}</p>
                  )}
                </div>
              </div>
            </div>
          ))}

          {entries.some((e) => e.status === "queued") && (
            <button
              onClick={uploadAll}
              className="w-full py-2 rounded-lg bg-accent hover:bg-accent-hover text-white text-xs font-medium transition-colors flex items-center justify-center gap-1.5"
              aria-label="Upload all queued files"
            >
              <Upload size={12} /> Upload all
            </button>
          )}
        </div>
      )}

      {/* Text ingestion */}
      <div className="rounded-lg border border-border bg-surface-2 p-3 space-y-2">
        <div className="flex items-center justify-between">
          <span className="text-xs font-medium text-text-secondary flex items-center gap-1">
            <FileType size={12} /> Ingest text
          </span>
          <select
            value={textSourceType}
            onChange={(e) => setTextSourceType(e.target.value)}
            className="text-xs bg-surface-3 border border-border rounded px-2 py-0.5 text-text-secondary focus:outline-none focus:border-accent"
            aria-label="Text source type"
          >
            <option value="text">text</option>
            <option value="markdown">markdown</option>
          </select>
        </div>
        <textarea
          value={textContent}
          onChange={(e) => setTextContent(e.target.value)}
          placeholder="Paste raw text or markdown to ingest…"
          rows={4}
          className="w-full text-xs rounded-lg border border-border bg-surface-3 px-3 py-2 text-text-primary placeholder:text-text-muted focus:border-accent focus:outline-none resize-none transition-colors"
          aria-label="Text content to ingest"
        />
        <button
          onClick={handleIngestText}
          disabled={!textContent.trim() || textLoading}
          className="w-full py-1.5 rounded-lg bg-surface-3 hover:bg-surface-4 border border-border text-xs text-text-secondary hover:text-text-primary disabled:opacity-40 disabled:cursor-not-allowed transition-colors flex items-center justify-center gap-1.5"
          aria-label="Ingest text"
        >
          {textLoading ? <span className="spinner w-3 h-3" /> : <Send size={11} />}
          Ingest text
        </button>
      </div>

      {/* Recent results */}
      {recentResults.length > 0 && (
        <div className="space-y-1">
          <p className="text-[10px] text-text-muted font-medium uppercase tracking-wider">Recent</p>
          {recentResults.map((r, i) => (
            <div key={i} className="text-[10px] text-success mono px-2 py-1 rounded bg-emerald-950/30 border border-emerald-800/20">
              {r}
            </div>
          ))}
        </div>
      )}
    </div>
  );
}

function StatusBadge({ status }: { status: FileUploadEntry["status"] }) {
  const map: Record<FileUploadEntry["status"], { label: string; cls: string }> = {
    queued: { label: "queued", cls: "text-text-muted bg-surface-3" },
    uploading: { label: "uploading", cls: "text-amber-400 bg-amber-950/40" },
    done: { label: "done", cls: "text-success bg-emerald-950/40" },
    error: { label: "error", cls: "text-danger bg-red-950/40" },
  };
  const { label, cls } = map[status];
  return (
    <span className={`text-[10px] px-1.5 py-0.5 rounded ${cls}`}>{label}</span>
  );
}
