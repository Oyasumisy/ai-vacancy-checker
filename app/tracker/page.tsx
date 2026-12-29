"use client";

import { useEffect, useMemo, useRef, useState } from "react";
import Link from "next/link";
import {
  Activity,
  ArrowRight,
  Download,
  GraduationCap,
  MessageSquare,
  StickyNote,
  Trash2,
} from "lucide-react";
import { ResultCard } from "@/components/ResultCard";
import {
  clearCloudHistory,
  deleteCloudHistoryItem,
  loadCloudHistory,
  updateCloudHistoryCoverLetter,
  updateCloudHistoryMeta,
  upsertCloudHistoryItem,
} from "@/lib/cloudStorage";
import {
  createDemoHistoryItems,
  loadDemoData,
  seedDemoTelemetry,
} from "@/lib/demoData";
import {
  clearHistory,
  clearTelemetry,
  deleteHistoryItem,
  exportTelemetryAsCsv,
  importHistoryFromJson,
  loadHistory,
  loadTelemetry,
  normalizeLastInterview,
  normalizeStatus,
  updateHistoryItemMeta,
} from "@/lib/storage";
import { useAuthMode } from "@/lib/useAuthMode";
import type {
  AnalysisResult,
  ApplicationStatus,
  HistoryItem,
  TelemetryEvent,
} from "@/types/vacancy";

const STATUS_META: Record<
  ApplicationStatus,
  { label: string; badgeClass: string }
> = {
  draft: {
    label: "Черновик",
    badgeClass: "border-zinc-700 bg-zinc-900 text-zinc-300",
  },
  applied: {
    label: "Откликнулся",
    badgeClass: "border-sky-500/40 bg-sky-500/15 text-sky-300",
  },
  screening: {
    label: "Скрининг",
    badgeClass: "border-violet-500/40 bg-violet-500/15 text-violet-300",
  },
  interview: {
    label: "Тех. интервью",
    badgeClass: "border-amber-500/40 bg-amber-500/15 text-amber-300",
  },
  offer: {
    label: "Оффер",
    badgeClass: "border-emerald-500/40 bg-emerald-500/15 text-emerald-300",
  },
  rejected: {
    label: "Отказ",
    badgeClass: "border-rose-500/40 bg-rose-500/15 text-rose-300",
  },
};

const STATUS_KEYS = Object.keys(STATUS_META) as ApplicationStatus[];

const VERDICT_META = {
  apply: {
    label: "Откликаться",
    badgeClass: "border-emerald-500/40 bg-emerald-500/15 text-emerald-300",
  },
  maybe: {
    label: "Под вопросом",
    badgeClass: "border-amber-500/40 bg-amber-500/15 text-amber-300",
  },
  risk: {
    label: "Есть риски",
    badgeClass: "border-orange-500/40 bg-orange-500/15 text-orange-300",
  },
  skip: {
    label: "Пропустить",
    badgeClass: "border-rose-500/40 bg-rose-500/15 text-rose-300",
  },
} as const;

type VerdictKey = keyof typeof VERDICT_META;
type NoteTimer = ReturnType<typeof setTimeout>;
type NoteTimerMap = Map<string, NoteTimer>;

const NOTES_SAVE_DEBOUNCE_MS = 600;

function resolveVerdict(value: unknown): VerdictKey {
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
    if (!cleaned) return 0;
    const parsed = Number(cleaned);
    if (Number.isFinite(parsed)) {
      return Math.max(0, Math.min(100, Math.round(parsed)));
    }
  }

  return 0;
}

export default function TrackerPage() {
  const { userId, authReady, isCloud, syncVersion } = useAuthMode();

  const [items, setItems] = useState<HistoryItem[]>([]);
  const [telemetry, setTelemetry] = useState<TelemetryEvent[]>([]);
  const [isStorageLoading, setIsStorageLoading] = useState(true);
  const [storageError, setStorageError] = useState<string | null>(null);
  const [showTelemetry, setShowTelemetry] = useState(false);
  const [filter, setFilter] = useState<"all" | ApplicationStatus>("all");
  const [search, setSearch] = useState("");
  const [verdictFilter, setVerdictFilter] = useState<"all" | VerdictKey>("all");
  const [backupMessage, setBackupMessage] = useState<string | null>(null);
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const fileInputRef = useRef<HTMLInputElement | null>(null);
  const noteTimersRef = useRef<NoteTimerMap>(new Map());
  const activeUserIdRef = useRef<string | null>(null);

  useEffect(() => {
    activeUserIdRef.current = userId;
  }, [userId]);

  useEffect(() => {
    return () => {
      for (const timer of noteTimersRef.current.values()) {
        clearTimeout(timer);
      }
      noteTimersRef.current.clear();
    };
  }, []);

  useEffect(() => {
    if (!authReady) return;

    let active = true;
    const capturedUserId = userId;

    for (const timer of noteTimersRef.current.values()) {
      clearTimeout(timer);
    }
    noteTimersRef.current.clear();

    async function hydrate() {
      setStorageError(null);
      setTelemetry(loadTelemetry());

      if (!isCloud) {
        const loaded = loadHistory();
        if (!active) return;
        setItems(loaded);
        setSelectedId((prev) =>
          prev && loaded.some((entry) => entry.id === prev)
            ? prev
            : (loaded[0]?.id ?? null)
        );
        setIsStorageLoading(false);
        return;
      }

      setIsStorageLoading(true);
      try {
        const loaded = await loadCloudHistory();
        if (!active || activeUserIdRef.current !== capturedUserId) return;
        setItems(loaded);
        setSelectedId((prev) =>
          prev && loaded.some((entry) => entry.id === prev)
            ? prev
            : (loaded[0]?.id ?? null)
        );
      } catch (err) {
        if (!active || activeUserIdRef.current !== capturedUserId) return;
        setStorageError(
          err instanceof Error
            ? `Не удалось загрузить вакансии из облака: ${err.message}`
            : "Не удалось загрузить вакансии из облака."
        );
      } finally {
        if (active && activeUserIdRef.current === capturedUserId) {
          setIsStorageLoading(false);
        }
      }
    }

    void hydrate();

    return () => {
      active = false;
      for (const timer of noteTimersRef.current.values()) {
        clearTimeout(timer);
      }
      noteTimersRef.current.clear();
    };
  }, [authReady, isCloud, userId, syncVersion]);

  const counts = useMemo(() => {
    const map: Record<ApplicationStatus, number> = {
      draft: 0,
      applied: 0,
      screening: 0,
      interview: 0,
      offer: 0,
      rejected: 0,
    };
    for (const item of items) {
      const st = item.status ?? "draft";
      map[st] += 1;
    }
    return map;
  }, [items]);

  const stats = useMemo(() => {
    const verdicts: Record<VerdictKey, number> = {
      apply: 0,
      maybe: 0,
      risk: 0,
      skip: 0,
    };
    let scoreSum = 0;

    for (const item of items) {
      verdicts[resolveVerdict(item.result.verdict)] += 1;
      scoreSum += getMatchScore(item.result);
    }

    const total = items.length;
    const avgScore = total > 0 ? Math.round(scoreSum / total) : 0;
    const inProgress = counts.applied + counts.screening + counts.interview;

    return {
      total,
      avgScore,
      verdicts,
      inProgress,
      offers: counts.offer,
    };
  }, [items, counts]);

  const telemetryStats = useMemo(() => {
    const source: "log" | "history" = telemetry.length > 0 ? "log" : "history";
    const rows =
      telemetry.length > 0
        ? telemetry.map((ev) => ({
            model: ev.model,
            durationMs: ev.durationMs,
            ok: ev.ok,
            fallbackUsed: Boolean(ev.fallbackUsed),
          }))
        : items
            .filter((item) => Boolean(item.result.meta))
            .map((item) => ({
              model: item.result.meta!.model,
              durationMs: item.result.meta!.durationMs,
              ok: true,
              fallbackUsed: Boolean(item.result.meta!.fallbackUsed),
            }));

    const total = rows.length;
    if (total === 0) {
      return {
        source,
        total: 0,
        successRate: 0,
        avgLatencyMs: 0,
        fallbacks: 0,
        byModel: [] as Array<{
          model: string;
          count: number;
          avgMs: number;
          share: number;
        }>,
      };
    }

    let okCount = 0;
    let totalMs = 0;
    let fallbacks = 0;
    const modelMap = new Map<string, { count: number; totalMs: number }>();

    for (const row of rows) {
      if (row.ok) okCount += 1;
      if (row.fallbackUsed) fallbacks += 1;
      totalMs += row.durationMs;

      const entry = modelMap.get(row.model) ?? { count: 0, totalMs: 0 };
      entry.count += 1;
      entry.totalMs += row.durationMs;
      modelMap.set(row.model, entry);
    }

    const byModel = Array.from(modelMap.entries())
      .map(([model, data]) => ({
        model,
        count: data.count,
        avgMs: Math.round(data.totalMs / data.count),
        share: Math.round((data.count / total) * 100),
      }))
      .sort((a, b) => b.count - a.count);

    return {
      source,
      total,
      successRate: Math.round((okCount / total) * 100),
      avgLatencyMs: Math.round(totalMs / total),
      fallbacks,
      byModel,
    };
  }, [telemetry, items]);

  const filteredItems = useMemo(() => {
    const q = search.trim().toLowerCase();
    return items.filter((item) => {
      const matchesStatus =
        filter === "all" || (item.status ?? "draft") === filter;
      const matchesVerdict =
        verdictFilter === "all" ||
        resolveVerdict(item.result.verdict) === verdictFilter;
      const matchesQuery =
        !q ||
        (item.result.roleTitle ?? "").toLowerCase().includes(q) ||
        (item.result.companyName ?? "").toLowerCase().includes(q) ||
        (item.notes ?? "").toLowerCase().includes(q);

      return matchesStatus && matchesVerdict && matchesQuery;
    });
  }, [items, filter, verdictFilter, search]);

  const hasActiveFilters =
    filter !== "all" || verdictFilter !== "all" || search.trim().length > 0;

  const selectedItem =
    filteredItems.find((item) => item.id === selectedId) ??
    filteredItems[0] ??
    null;

  function resetFilters() {
    setFilter("all");
    setVerdictFilter("all");
    setSearch("");
  }

  async function handleStatusChange(id: string, status: ApplicationStatus) {
    setStorageError(null);

    if (!isCloud) {
      setItems(updateHistoryItemMeta(id, { status }));
      return;
    }

    const prevStatus = items.find((item) => item.id === id)?.status ?? "draft";
    const capturedUserId = userId;
    setItems((prev) =>
      prev.map((item) => (item.id === id ? { ...item, status } : item))
    );

    try {
      await updateCloudHistoryMeta(id, { status });
    } catch (err) {
      if (activeUserIdRef.current !== capturedUserId) return;
      setItems((prev) =>
        prev.map((item) =>
          item.id === id ? { ...item, status: prevStatus } : item
        )
      );
      setStorageError(
        err instanceof Error
          ? `Не удалось обновить статус: ${err.message}`
          : "Не удалось обновить статус."
      );
    }
  }

  function handleNotesChange(id: string, notes: string) {
    setStorageError(null);

    if (!isCloud) {
      setItems(updateHistoryItemMeta(id, { notes }));
      return;
    }

    const capturedUserId = userId;
    setItems((prev) =>
      prev.map((item) => (item.id === id ? { ...item, notes } : item))
    );

    const prevTimer = noteTimersRef.current.get(id);
    if (prevTimer) {
      clearTimeout(prevTimer);
    }

    const timer = setTimeout(() => {
      noteTimersRef.current.delete(id);
      if (activeUserIdRef.current !== capturedUserId) return;
      updateCloudHistoryMeta(id, { notes }).catch((err) => {
        if (activeUserIdRef.current !== capturedUserId) return;
        setStorageError(
          err instanceof Error
            ? `Не удалось сохранить заметку: ${err.message}`
            : "Не удалось сохранить заметку."
        );
      });
    }, NOTES_SAVE_DEBOUNCE_MS);

    noteTimersRef.current.set(id, timer);
  }

  function handleLetterUpdated(coverLetter: string, targetId?: string | null) {
    if (!targetId) return;
    setItems((prev) =>
      prev.map((item) =>
        item.id === targetId
          ? { ...item, result: { ...item.result, coverLetter } }
          : item
      )
    );

    if (isCloud) {
      const capturedUserId = userId;
      updateCloudHistoryCoverLetter(targetId, coverLetter).catch((err) => {
        if (activeUserIdRef.current !== capturedUserId) return;
        setStorageError(
          err instanceof Error
            ? `Не удалось сохранить письмо в облако: ${err.message}`
            : "Не удалось сохранить письмо в облако."
        );
      });
    }
  }

  async function handleDelete(id: string) {
    setStorageError(null);

    const timer = noteTimersRef.current.get(id);
    if (timer) {
      clearTimeout(timer);
      noteTimersRef.current.delete(id);
    }

    if (isCloud) {
      try {
        await deleteCloudHistoryItem(id);
        const next = items.filter((item) => item.id !== id);
        setItems(next);
        if (selectedId === id) {
          setSelectedId(next[0]?.id ?? null);
        }
      } catch (err) {
        setStorageError(
          err instanceof Error
            ? `Не удалось удалить запись: ${err.message}`
            : "Не удалось удалить запись."
        );
      }
      return;
    }

    const next = deleteHistoryItem(id);
    setItems(next);
    if (selectedId === id) {
      setSelectedId(next[0]?.id ?? null);
    }
  }

  async function handleClear() {
    setStorageError(null);

    for (const timer of noteTimersRef.current.values()) {
      clearTimeout(timer);
    }
    noteTimersRef.current.clear();

    if (isCloud) {
      try {
        await clearCloudHistory();
        setItems([]);
        setSelectedId(null);
        setBackupMessage(null);
        resetFilters();
      } catch (err) {
        setStorageError(
          err instanceof Error
            ? `Не удалось очистить трекер: ${err.message}`
            : "Не удалось очистить трекер."
        );
      }
      return;
    }

    clearHistory();
    setItems([]);
    setSelectedId(null);
    setBackupMessage(null);
    resetFilters();
  }

  async function handleLoadDemo() {
    setStorageError(null);

    if (isCloud) {
      try {
        const existingIds = new Set(items.map((entry) => entry.id));
        const missingDemoItems = createDemoHistoryItems().filter(
          (entry) => !existingIds.has(entry.id)
        );

        for (const entry of missingDemoItems) {
          await upsertCloudHistoryItem(entry);
        }

        const telemetryAdded = seedDemoTelemetry();
        const updated = await loadCloudHistory();
        setItems(updated);
        setTelemetry(loadTelemetry());
        if (
          (!selectedId || !updated.some((entry) => entry.id === selectedId)) &&
          updated[0]
        ) {
          setSelectedId(updated[0].id);
        }
        setBackupMessage(
          `Добавлено демо-вакансий в облако: ${missingDemoItems.length}` +
            (missingDemoItems.length === 0 ? " (все уже есть)" : "") +
            (telemetryAdded > 0
              ? `, демо-логов телеметрии: ${telemetryAdded}.`
              : ".")
        );
      } catch (err) {
        setStorageError(
          err instanceof Error
            ? `Не удалось загрузить демо-данные в облако: ${err.message}`
            : "Не удалось загрузить демо-данные в облако."
        );
      }
      return;
    }

    const { imported, telemetryAdded } = loadDemoData();
    const updated = loadHistory();
    setItems(updated);
    setTelemetry(loadTelemetry());
    if (
      (!selectedId || !updated.some((entry) => entry.id === selectedId)) &&
      updated[0]
    ) {
      setSelectedId(updated[0].id);
    }
    setBackupMessage(
      `Загружено демо-вакансий: ${imported}` +
        (telemetryAdded > 0
          ? `, демо-логов телеметрии: ${telemetryAdded}.`
          : ".")
    );
  }

  function handleClearTelemetry() {
    clearTelemetry();
    setTelemetry([]);
    setBackupMessage("Журнал телеметрии очищен.");
  }

  function handleExportTelemetryCsv() {
    if (telemetry.length === 0) return;
    const csv = exportTelemetryAsCsv();
    const blob = new Blob(["\uFEFF" + csv], {
      type: "text/csv;charset=utf-8;",
    });
    const url = URL.createObjectURL(blob);
    const a = document.createElement("a");
    a.href = url;
    a.download = `ai-telemetry-${new Date().toISOString().slice(0, 10)}.csv`;
    a.click();
    URL.revokeObjectURL(url);
    setBackupMessage("Телеметрия скачана в CSV (UTF-8 для Excel).");
  }

  function handleExport() {
    const json = JSON.stringify(
      {
        version: 1,
        exportedAt: new Date().toISOString(),
        items,
      },
      null,
      2
    );
    const blob = new Blob([json], { type: "application/json" });
    const url = URL.createObjectURL(blob);
    const a = document.createElement("a");
    a.href = url;
    a.download = `vacancy-tracker-backup-${new Date().toISOString().slice(0, 10)}.json`;
    a.click();
    URL.revokeObjectURL(url);
    setBackupMessage("Бэкап скачан в JSON.");
  }

  async function handleImport(event: React.ChangeEvent<HTMLInputElement>) {
    const file = event.target.files?.[0];
    if (!file) return;
    setStorageError(null);

    try {
      const text = await file.text();

      if (isCloud) {
        const parsed = JSON.parse(text) as unknown;
        const incoming = Array.isArray(parsed)
          ? parsed
          : parsed &&
              typeof parsed === "object" &&
              "items" in parsed &&
              Array.isArray((parsed as { items: unknown }).items)
            ? (parsed as { items: unknown[] }).items
            : null;

        if (!incoming) {
          throw new Error(
            "Неверный формат файла: ожидается массив или объект с полем items."
          );
        }

        const existingIds = new Set(items.map((item) => item.id));
        const seenIncomingIds = new Set<string>();
        let imported = 0;

        for (const entry of incoming) {
          if (
            !entry ||
            typeof entry !== "object" ||
            !("id" in entry) ||
            typeof (entry as { id: unknown }).id !== "string" ||
            !("result" in entry) ||
            typeof (entry as { result: unknown }).result !== "object" ||
            !(entry as { result: unknown }).result
          ) {
            continue;
          }

          const raw = entry as Record<string, unknown>;
          const itemId = raw.id as string;
          if (!itemId.trim()) continue;

          if (!existingIds.has(itemId) && !seenIncomingIds.has(itemId)) {
            imported += 1;
          }
          seenIncomingIds.add(itemId);

          const normalized: HistoryItem = {
            id: itemId,
            createdAt:
              typeof raw.createdAt === "string"
                ? raw.createdAt
                : new Date().toISOString(),
            vacancyPreview:
              typeof raw.vacancyPreview === "string" ? raw.vacancyPreview : "",
            result: raw.result as AnalysisResult,
            status: normalizeStatus(raw.status),
            notes: typeof raw.notes === "string" ? raw.notes : "",
            ...(normalizeLastInterview(raw.lastInterview)
              ? { lastInterview: normalizeLastInterview(raw.lastInterview) }
              : {}),
          };

          await upsertCloudHistoryItem(normalized);
        }

        const updated = await loadCloudHistory();
        setItems(updated);
        if (!selectedId && updated[0]) {
          setSelectedId(updated[0].id);
        }
        setBackupMessage(
          `Импортировано новых в облако: ${imported}. Всего в базе: ${updated.length}.`
        );
      } else {
        const { imported, total } = importHistoryFromJson(text);
        const updated = loadHistory();
        setItems(updated);
        if (!selectedId && updated[0]) {
          setSelectedId(updated[0].id);
        }
        setBackupMessage(
          `Импортировано новых: ${imported}. Всего в базе: ${total}.`
        );
      }
    } catch (err) {
      setBackupMessage(
        err instanceof Error ? err.message : "Не удалось импортировать файл."
      );
    } finally {
      event.target.value = "";
    }
  }

  return (
    <main className="mx-auto max-w-6xl px-4 py-8">
      <div className="mb-6 flex flex-wrap items-center justify-between gap-4">
        <div>
          <h1 className="text-xl font-bold tracking-tight text-zinc-100">
            Трекер откликов
          </h1>
          <p className="text-sm text-zinc-400">
            Статусы, заметки, симулятор интервью и метрики работы ИИ ·{" "}
            <span className={isCloud ? "text-emerald-400" : "text-zinc-500"}>
              {isCloud ? "облако (Supabase)" : "локально (гость)"}
            </span>
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <button
            type="button"
            onClick={() => void handleLoadDemo()}
            className="rounded-lg border border-zinc-700 bg-zinc-900 px-3 py-2 text-xs font-medium text-zinc-200 transition hover:border-amber-500/50 hover:text-amber-300"
          >
            Демо-данные
          </button>
          <Link
            href="/compare"
            className="rounded-lg border border-zinc-700 bg-zinc-900 px-3 py-2 text-xs font-medium text-zinc-200 transition hover:border-emerald-500/50 hover:text-emerald-300"
          >
            Сравнить
          </Link>
          {items.length > 0 && (
            <button
              type="button"
              onClick={() => void handleClear()}
              className="rounded-lg border border-zinc-800 bg-zinc-900 px-3 py-2 text-xs text-zinc-400 transition hover:border-rose-500/40 hover:text-rose-300"
            >
              Очистить всё
            </button>
          )}
          <Link
            href="/check"
            className="inline-flex items-center gap-1.5 rounded-lg bg-emerald-500 px-3.5 py-2 text-xs font-semibold text-zinc-950 transition hover:bg-emerald-400"
          >
            Новая проверка
            <ArrowRight className="h-3.5 w-3.5" />
          </Link>
        </div>
      </div>

      {storageError && (
        <p className="mb-4 rounded-lg border border-rose-500/40 bg-rose-500/10 px-3 py-2 text-xs text-rose-300">
          {storageError}
        </p>
      )}

      {/* Мини-аналитика */}
      {items.length > 0 && (
        <div className="mb-4 grid grid-cols-2 gap-3 sm:grid-cols-4">
          <div className="rounded-xl border border-zinc-800 bg-zinc-900/60 p-3">
            <p className="text-[11px] uppercase tracking-wide text-zinc-500">
              Всего проверено
            </p>
            <p className="mt-1 text-xl font-bold text-zinc-100">
              {stats.total}
            </p>
          </div>
          <div className="rounded-xl border border-zinc-800 bg-zinc-900/60 p-3">
            <p className="text-[11px] uppercase tracking-wide text-zinc-500">
              Среднее совпадение
            </p>
            <p className="mt-1 text-xl font-bold text-emerald-300">
              {stats.avgScore}%
            </p>
          </div>
          <div className="rounded-xl border border-zinc-800 bg-zinc-900/60 p-3">
            <p className="text-[11px] uppercase tracking-wide text-zinc-500">
              В работе / Офферы
            </p>
            <p className="mt-1 text-xl font-bold text-zinc-100">
              {stats.inProgress}
              <span className="ml-1.5 text-sm font-medium text-emerald-300">
                / {stats.offers}
              </span>
            </p>
          </div>
          <div className="rounded-xl border border-zinc-800 bg-zinc-900/60 p-3">
            <p className="text-[11px] uppercase tracking-wide text-zinc-500">
              По вердиктам
            </p>
            <div className="mt-1.5 flex flex-wrap gap-1.5 text-xs font-semibold">
              <span className="text-emerald-300">
                ✓ {stats.verdicts.apply}
              </span>
              <span className="text-zinc-600">·</span>
              <span className="text-amber-300">? {stats.verdicts.maybe}</span>
              {stats.verdicts.risk > 0 && (
                <>
                  <span className="text-zinc-600">·</span>
                  <span className="text-orange-300">
                    ! {stats.verdicts.risk}
                  </span>
                </>
              )}
              <span className="text-zinc-600">·</span>
              <span className="text-rose-300">✕ {stats.verdicts.skip}</span>
            </div>
          </div>
        </div>
      )}

      {/* Телеметрия ИИ (метрики для диплома и мониторинга) */}
      {telemetryStats.total > 0 && (
        <div className="mb-4 rounded-xl border border-zinc-800 bg-zinc-900/60 p-3">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <button
              type="button"
              onClick={() => setShowTelemetry((prev) => !prev)}
              className="inline-flex flex-wrap items-center gap-2 text-left text-xs text-zinc-300 transition hover:text-zinc-100"
            >
              <Activity className="h-3.5 w-3.5 text-emerald-400" />
              <span className="font-semibold text-zinc-100">
                Телеметрия ИИ
              </span>
              <span className="text-zinc-500">
                ({telemetryStats.source === "log" ? "журнал" : "по разборам"}:{" "}
                {telemetryStats.total})
              </span>
              <span className="text-zinc-600">·</span>
              <span>
                Успех:{" "}
                <strong className="text-emerald-300">
                  {telemetryStats.successRate}%
                </strong>
              </span>
              <span className="text-zinc-600">·</span>
              <span>
                Ср. ответ:{" "}
                <strong className="text-zinc-100">
                  {telemetryStats.avgLatencyMs} мс
                </strong>
              </span>
              <span className="text-zinc-600">·</span>
              <span>
                Фолбэки:{" "}
                <strong className="text-amber-300">
                  {telemetryStats.fallbacks}
                </strong>
              </span>
              <span className="ml-1 text-[11px] text-emerald-400">
                {showTelemetry ? "Скрыть" : "Подробнее"}
              </span>
            </button>

            <div className="flex items-center gap-2">
              <button
                type="button"
                onClick={handleExportTelemetryCsv}
                disabled={telemetry.length === 0}
                className="inline-flex items-center gap-1 rounded-lg border border-zinc-700 bg-zinc-950 px-2.5 py-1 text-[11px] font-medium text-zinc-200 transition hover:bg-zinc-800 disabled:opacity-40"
              >
                <Download className="h-3 w-3" />
                CSV
              </button>
              {telemetry.length > 0 && (
                <button
                  type="button"
                  onClick={handleClearTelemetry}
                  className="rounded-lg border border-zinc-800 bg-zinc-950 px-2.5 py-1 text-[11px] text-zinc-400 transition hover:border-rose-500/40 hover:text-rose-300"
                >
                  Очистить лог
                </button>
              )}
            </div>
          </div>

          {showTelemetry && (
            <div className="mt-3 grid gap-2 border-t border-zinc-800 pt-3 sm:grid-cols-3">
              {telemetryStats.byModel.map((entry) => (
                <div
                  key={entry.model}
                  className="rounded-lg border border-zinc-800 bg-zinc-950/80 px-3 py-2 text-xs"
                >
                  <div className="flex items-center justify-between gap-2">
                    <span className="truncate font-medium text-zinc-200">
                      {entry.model}
                    </span>
                    <span className="shrink-0 font-semibold text-emerald-300">
                      {entry.share}%
                    </span>
                  </div>
                  <div className="mt-1.5 h-1.5 overflow-hidden rounded-full bg-zinc-800">
                    <div
                      className="h-full rounded-full bg-emerald-500/80"
                      style={{ width: `${entry.share}%` }}
                    />
                  </div>
                  <p className="mt-1 text-[11px] text-zinc-500">
                    Вызовов: {entry.count} · Ср. задержка: {entry.avgMs} мс
                  </p>
                </div>
              ))}
            </div>
          )}
        </div>
      )}

      {/* Поиск, фильтр по вердикту и экспорт/импорт */}
      <div className="mb-4 flex flex-wrap items-center justify-between gap-3 rounded-xl border border-zinc-800 bg-zinc-900/60 p-3">
        <div className="flex flex-1 flex-wrap items-center gap-2">
          <input
            type="text"
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            placeholder="Поиск по роли, компании или заметкам..."
            className="w-full max-w-xs rounded-lg border border-zinc-700 bg-zinc-950 px-3 py-1.5 text-xs text-zinc-100 placeholder-zinc-500 focus:border-emerald-500 focus:outline-none"
          />

          <select
            value={verdictFilter}
            onChange={(e) =>
              setVerdictFilter(e.target.value as "all" | VerdictKey)
            }
            className="rounded-lg border border-zinc-700 bg-zinc-950 px-2.5 py-1.5 text-xs text-zinc-200 focus:border-emerald-500 focus:outline-none"
          >
            <option value="all">Все вердикты</option>
            <option value="apply">Откликаться</option>
            <option value="maybe">Под вопросом</option>
            <option value="risk">Есть риски</option>
            <option value="skip">Пропустить</option>
          </select>

          {hasActiveFilters && (
            <button
              type="button"
              onClick={resetFilters}
              className="rounded-lg border border-zinc-800 bg-zinc-950 px-2.5 py-1.5 text-xs text-zinc-400 transition hover:text-zinc-200"
            >
              Сбросить
            </button>
          )}
        </div>

        <div className="flex items-center gap-2">
          <button
            type="button"
            onClick={handleExport}
            disabled={items.length === 0}
            className="rounded-lg border border-zinc-700 bg-zinc-900 px-3 py-1.5 text-xs font-medium text-zinc-200 transition hover:bg-zinc-800 disabled:opacity-50"
          >
            Экспорт JSON
          </button>
          <button
            type="button"
            onClick={() => fileInputRef.current?.click()}
            className="rounded-lg bg-emerald-500 px-3 py-1.5 text-xs font-semibold text-zinc-950 transition hover:bg-emerald-400"
          >
            Импорт JSON
          </button>
          <input
            ref={fileInputRef}
            type="file"
            accept="application/json"
            onChange={handleImport}
            className="hidden"
          />
        </div>

        {backupMessage && (
          <p className="w-full text-xs text-emerald-300">{backupMessage}</p>
        )}
      </div>

      {/* Сводка по статусам + фильтр */}
      <div className="mb-6 flex flex-wrap gap-2">
        <button
          type="button"
          onClick={() => setFilter("all")}
          className={`rounded-lg border px-3 py-1.5 text-xs font-medium transition ${
            filter === "all"
              ? "border-emerald-500/50 bg-emerald-500/15 text-emerald-300"
              : "border-zinc-800 bg-zinc-900/60 text-zinc-400 hover:text-zinc-200"
          }`}
        >
          Все ({items.length})
        </button>

        {STATUS_KEYS.map((status) => (
          <button
            key={status}
            type="button"
            onClick={() => setFilter(status)}
            className={`rounded-lg border px-3 py-1.5 text-xs font-medium transition ${
              filter === status
                ? STATUS_META[status].badgeClass
                : "border-zinc-800 bg-zinc-900/60 text-zinc-400 hover:text-zinc-200"
            }`}
          >
            {STATUS_META[status].label} ({counts[status]})
          </button>
        ))}
      </div>

      {isStorageLoading ? (
        <div className="rounded-xl border border-zinc-800 bg-zinc-900/40 p-10 text-center text-sm text-zinc-400">
          Загрузка трекера...
        </div>
      ) : items.length === 0 ? (
        <div className="rounded-xl border border-dashed border-zinc-800 bg-zinc-900/30 p-10 text-center">
          <p className="text-sm font-medium text-zinc-300">
            В трекере пока пусто
          </p>
          <p className="mt-1 text-xs text-zinc-500">
            Проверь первую вакансию в анализаторе — она автоматически появится
            здесь.
          </p>
          <Link
            href="/check"
            className="mt-4 inline-flex items-center gap-1.5 rounded-lg bg-emerald-500 px-4 py-2 text-xs font-semibold text-zinc-950 hover:bg-emerald-400"
          >
            Перейти в анализатор
            <ArrowRight className="h-3.5 w-3.5" />
          </Link>
        </div>
      ) : (
        <div className="grid gap-6 lg:grid-cols-12">
          <div className="space-y-3 lg:col-span-5">
            {filteredItems.length === 0 ? (
              <div className="rounded-xl border border-dashed border-zinc-800 p-6 text-center text-xs text-zinc-500">
                <p>По текущим фильтрам ничего не найдено.</p>
                {hasActiveFilters && (
                  <button
                    type="button"
                    onClick={resetFilters}
                    className="mt-3 rounded-lg border border-zinc-700 bg-zinc-900 px-3 py-1.5 text-xs text-zinc-200 transition hover:bg-zinc-800"
                  >
                    Сбросить фильтры
                  </button>
                )}
              </div>
            ) : (
              filteredItems.map((item) => {
                const status = item.status ?? "draft";
                const active = selectedItem?.id === item.id;
                const score = getMatchScore(item.result);
                const verdictKey = resolveVerdict(item.result.verdict);
                const verdictMeta = VERDICT_META[verdictKey];

                return (
                  <div
                    key={item.id}
                    onClick={() => setSelectedId(item.id)}
                    className={`cursor-pointer rounded-xl border p-4 transition ${
                      active
                        ? "border-emerald-500/60 bg-zinc-900"
                        : "border-zinc-800 bg-zinc-900/50 hover:border-zinc-700"
                    }`}
                  >
                    <div className="flex items-start justify-between gap-2">
                      <div>
                        <h2 className="text-sm font-semibold text-zinc-100">
                          {item.result.roleTitle || "Роль не указана"}
                        </h2>
                        <p className="text-xs text-zinc-400">
                          {item.result.companyName || "Компания не указана"} ·{" "}
                          <span className="font-medium text-emerald-300">
                            {score}%
                          </span>
                        </p>
                      </div>

                      <button
                        type="button"
                        onClick={(e) => {
                          e.stopPropagation();
                          void handleDelete(item.id);
                        }}
                        aria-label="Удалить отклик"
                        className="rounded-md p-1 text-zinc-500 transition hover:bg-zinc-800 hover:text-rose-300"
                      >
                        <Trash2 className="h-4 w-4" />
                      </button>
                    </div>

                    <div
                      className="mt-3 flex flex-wrap items-center gap-2"
                      onClick={(e) => e.stopPropagation()}
                    >
                      <select
                        value={status}
                        onChange={(e) =>
                          void handleStatusChange(
                            item.id,
                            e.target.value as ApplicationStatus
                          )
                        }
                        className={`rounded-md border px-2 py-1 text-xs font-medium focus:outline-none ${STATUS_META[status].badgeClass}`}
                      >
                        {STATUS_KEYS.map((st) => (
                          <option
                            key={st}
                            value={st}
                            className="bg-zinc-950 text-zinc-100"
                          >
                            {STATUS_META[st].label}
                          </option>
                        ))}
                      </select>

                      <span
                        className={`rounded-full border px-2 py-0.5 text-[11px] font-medium ${verdictMeta.badgeClass}`}
                      >
                        {verdictMeta.label}
                      </span>

                      {item.lastInterview ? (
                        <Link
                          href={`/interview/${item.id}`}
                          onClick={(e) => e.stopPropagation()}
                          title={`Ответов: ${item.lastInterview.answersCount} · ${new Date(item.lastInterview.finishedAt).toLocaleDateString("ru-RU")}`}
                          className="inline-flex items-center gap-1 rounded-full border border-sky-500/40 bg-sky-500/10 px-2 py-0.5 text-[11px] font-medium text-sky-300 transition hover:bg-sky-500/20"
                        >
                          <GraduationCap className="h-3 w-3" />
                          Интервью: {item.lastInterview.averageScore}/100
                        </Link>
                      ) : (
                        <Link
                          href={`/interview/${item.id}`}
                          onClick={(e) => e.stopPropagation()}
                          className="inline-flex items-center gap-1 rounded-full border border-zinc-700 bg-zinc-950 px-2 py-0.5 text-[11px] font-medium text-zinc-300 transition hover:border-emerald-500/40 hover:text-emerald-300"
                        >
                          <MessageSquare className="h-3 w-3" />
                          Интервью
                        </Link>
                      )}
                    </div>

                    <div
                      className="mt-2.5 flex items-start gap-1.5"
                      onClick={(e) => e.stopPropagation()}
                    >
                      <StickyNote className="mt-1.5 h-3.5 w-3.5 shrink-0 text-zinc-500" />
                      <input
                        type="text"
                        value={item.notes ?? ""}
                        onChange={(e) =>
                          handleNotesChange(item.id, e.target.value)
                        }
                        placeholder="Заметка: контакт рекрутера, дата созвона..."
                        className="w-full rounded-md border border-zinc-800 bg-zinc-950/80 px-2 py-1 text-xs text-zinc-200 placeholder-zinc-600 focus:border-emerald-500/60 focus:outline-none"
                      />
                    </div>
                  </div>
                );
              })
            )}
          </div>

          <div className="lg:col-span-7">
            {selectedItem ? (
              <ResultCard
                result={selectedItem.result}
                historyId={selectedItem.id}
                isCloud={isCloud}
                onLetterUpdated={handleLetterUpdated}
              />
            ) : (
              <div className="rounded-xl border border-dashed border-zinc-800 p-8 text-center text-sm text-zinc-500">
                Нет записей для выбранного фильтра.
              </div>
            )}
          </div>
        </div>
      )}
    </main>
  );
}