"use client";

import { Clock, Trash2 } from "lucide-react";
import type { HistoryItem, Verdict } from "@/types/vacancy";

interface HistoryListProps {
  items: HistoryItem[];
  activeId: string | null;
  onSelect: (item: HistoryItem) => void;
  onDelete: (id: string) => void;
  onClearAll: () => void;
}

const DOT_COLORS: Record<Verdict, string> = {
  apply: "bg-emerald-400",
  maybe: "bg-amber-400",
  risk: "bg-orange-400",
  skip: "bg-rose-400",
};

function resolveVerdict(value: unknown): Verdict {
  if (typeof value === "string") {
    const normalized = value.trim().toLowerCase();
    if (
      normalized === "apply" ||
      normalized === "maybe" ||
      normalized === "risk" ||
      normalized === "skip"
    ) {
      return normalized;
    }
  }
  return "maybe";
}

function getMatchScore(result: HistoryItem["result"]): number {
  const candidate = result as unknown as Record<string, unknown>;
  const raw: unknown =
    candidate.fitScore !== undefined &&
    candidate.fitScore !== null &&
    candidate.fitScore !== ""
      ? candidate.fitScore
      : candidate.matchPercent;

  if (typeof raw === "number" && Number.isFinite(raw)) {
    return Math.max(0, Math.min(100, Math.round(raw)));
  }

  if (typeof raw === "string") {
    const cleaned = raw.replace(/[^\d.]/g, "");
    const parsed = Number(cleaned);
    if (cleaned && Number.isFinite(parsed)) {
      return Math.max(0, Math.min(100, Math.round(parsed)));
    }
  }

  return 0;
}

export function HistoryList({
  items,
  activeId,
  onSelect,
  onDelete,
  onClearAll,
}: HistoryListProps) {
  return (
    <aside className="rounded-xl border border-zinc-800 bg-zinc-900/60 p-5">
      <div className="mb-4 flex items-center justify-between gap-2">
        <div className="flex items-center gap-2">
          <Clock className="h-5 w-5 text-emerald-400" />
          <h2 className="text-base font-semibold text-zinc-100">
            История ({items.length})
          </h2>
        </div>

        {items.length > 0 && (
          <button
            type="button"
            onClick={onClearAll}
            className="text-xs text-zinc-400 transition hover:text-rose-400"
          >
            Очистить всё
          </button>
        )}
      </div>

      {items.length === 0 ? (
        <p className="text-sm text-zinc-500">
          Здесь будут сохраняться твои прошлые проверки вакансий.
        </p>
      ) : (
        <ul className="space-y-2">
          {items.map((item) => {
            const isActive = item.id === activeId;
            const verdict = resolveVerdict(item.result.verdict);
            const score = getMatchScore(item.result);

            return (
              <li
                key={item.id}
                className={`group flex items-start justify-between gap-2 rounded-lg border p-3 transition ${
                  isActive
                    ? "border-emerald-500/60 bg-emerald-500/10"
                    : "border-zinc-800 bg-zinc-950/60 hover:border-zinc-700"
                }`}
              >
                <button
                  type="button"
                  onClick={() => onSelect(item)}
                  className="min-w-0 flex-1 text-left"
                >
                  <div className="flex items-center gap-2">
                    <span
                      className={`h-2 w-2 shrink-0 rounded-full ${DOT_COLORS[verdict]}`}
                    />
                    <span className="truncate text-sm font-medium text-zinc-100">
                      {item.result.roleTitle || "Роль не указана"}
                    </span>
                  </div>
                  <div className="mt-1 flex items-center justify-between text-xs text-zinc-400">
                    <span className="truncate">
                      {item.result.companyName || "Компания не указана"}
                    </span>
                    <span className="ml-2 shrink-0 font-semibold text-zinc-300">
                      {score}%
                    </span>
                  </div>
                </button>

                <button
                  type="button"
                  onClick={() => onDelete(item.id)}
                  title="Удалить"
                  aria-label="Удалить запись"
                  className="shrink-0 rounded p-1 text-zinc-500 opacity-70 transition hover:bg-zinc-800 hover:text-rose-400 hover:opacity-100"
                >
                  <Trash2 className="h-3.5 w-3.5" />
                </button>
              </li>
            );
          })}
        </ul>
      )}
    </aside>
  );
}