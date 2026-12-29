"use client";

import { useEffect, useMemo, useRef, useState } from "react";
import Link from "next/link";
import {
  AlertTriangle,
  ArrowLeft,
  ArrowRight,
  Check,
  CheckCircle2,
  FileText,
  GraduationCap,
  HelpCircle,
  ShieldAlert,
  Sparkles,
  XCircle,
} from "lucide-react";
import { loadCloudHistory, upsertCloudHistoryItem } from "@/lib/cloudStorage";
import {
  createDemoHistoryItems,
  loadDemoData,
  seedDemoTelemetry,
} from "@/lib/demoData";
import { loadHistory } from "@/lib/storage";
import { useAuthMode } from "@/lib/useAuthMode";
import type {
  AnalysisResult,
  ApplicationStatus,
  HistoryItem,
  Verdict,
} from "@/types/vacancy";

const MAX_SELECTED = 3;

const VERDICT_META: Record<
  Verdict,
  {
    label: string;
    className: string;
    Icon: typeof CheckCircle2;
  }
> = {
  apply: {
    label: "Откликаться",
    className: "border-emerald-500/40 bg-emerald-500/15 text-emerald-300",
    Icon: CheckCircle2,
  },
  maybe: {
    label: "Под вопросом",
    className: "border-amber-500/40 bg-amber-500/15 text-amber-300",
    Icon: HelpCircle,
  },
  risk: {
    label: "Есть риски",
    className: "border-orange-500/40 bg-orange-500/15 text-orange-300",
    Icon: ShieldAlert,
  },
  skip: {
    label: "Пропустить",
    className: "border-rose-500/40 bg-rose-500/15 text-rose-300",
    Icon: XCircle,
  },
};

const STATUS_LABELS: Record<ApplicationStatus, string> = {
  draft: "Черновик",
  applied: "Откликнулся",
  screening: "Скрининг",
  interview: "Тех. интервью",
  offer: "Оффер",
  rejected: "Отказ",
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

function resolveScore(result: AnalysisResult): number {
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

function getRedFlags(result: AnalysisResult): string[] {
  const raw = (result as unknown as Record<string, unknown>).redFlags;
  if (!Array.isArray(raw)) return [];
  return raw.map((entry) => String(entry).trim()).filter(Boolean);
}

function normalizeGapKey(text: string): string {
  return text.trim().toLowerCase().replace(/\s+/g, " ");
}

export default function ComparePage() {
  const { userId, authReady, isCloud, syncVersion } = useAuthMode();

  const [items, setItems] = useState<HistoryItem[]>([]);
  const [selectedIds, setSelectedIds] = useState<string[]>([]);
  const [isStorageLoading, setIsStorageLoading] = useState(true);
  const [storageError, setStorageError] = useState<string | null>(null);
  const [copiedMd, setCopiedMd] = useState(false);
  const [notice, setNotice] = useState<string | null>(null);
  const activeUserIdRef = useRef<string | null>(null);

  useEffect(() => {
    activeUserIdRef.current = userId;
  }, [userId]);

  useEffect(() => {
    if (!authReady) return;

    let active = true;
    const capturedUserId = userId;

    async function hydrate() {
      setStorageError(null);

      if (!isCloud) {
        const loaded = loadHistory();
        if (!active) return;
        setItems(loaded);
        setSelectedIds(loaded.slice(0, MAX_SELECTED).map((item) => item.id));
        setIsStorageLoading(false);
        return;
      }

      setIsStorageLoading(true);
      try {
        const loaded = await loadCloudHistory();
        if (!active || activeUserIdRef.current !== capturedUserId) return;
        setItems(loaded);
        setSelectedIds(loaded.slice(0, MAX_SELECTED).map((item) => item.id));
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
    };
  }, [authReady, isCloud, userId, syncVersion]);

  const selectedItems = useMemo(
    () =>
      selectedIds
        .map((id) => items.find((item) => item.id === id))
        .filter((item): item is HistoryItem => Boolean(item)),
    [items, selectedIds]
  );

  const insights = useMemo(() => {
    if (selectedItems.length < 2) {
      return {
        bestScoreId: null as string | null,
        bestScore: 0,
        fewestFlagsId: null as string | null,
        fewestFlagsCount: 0,
        sharedGaps: [] as Array<{ label: string; key: string; count: number }>,
        sharedGapKeys: new Set<string>(),
      };
    }

    let bestScoreId = selectedItems[0].id;
    let bestScore = resolveScore(selectedItems[0].result);

    let fewestFlagsId = selectedItems[0].id;
    let fewestFlagsCount = getRedFlags(selectedItems[0].result).length;

    const gapMap = new Map<string, { label: string; count: number }>();

    for (const item of selectedItems) {
      const score = resolveScore(item.result);
      if (score > bestScore) {
        bestScore = score;
        bestScoreId = item.id;
      }

      const flagsCount = getRedFlags(item.result).length;
      if (flagsCount < fewestFlagsCount) {
        fewestFlagsCount = flagsCount;
        fewestFlagsId = item.id;
      }

      const seenInItem = new Set<string>();
      const gaps = Array.isArray(item.result.gaps) ? item.result.gaps : [];
      for (const gap of gaps) {
        const clean = gap.trim();
        if (!clean) continue;
        const key = normalizeGapKey(clean);
        if (seenInItem.has(key)) continue;
        seenInItem.add(key);

        const existing = gapMap.get(key);
        if (existing) {
          existing.count += 1;
        } else {
          gapMap.set(key, { label: clean, count: 1 });
        }
      }
    }

    const sharedGaps = Array.from(gapMap.entries())
      .filter(([, value]) => value.count >= 2)
      .map(([key, value]) => ({
        key,
        label: value.label,
        count: value.count,
      }))
      .sort((a, b) => b.count - a.count);

    return {
      bestScoreId,
      bestScore,
      fewestFlagsId,
      fewestFlagsCount,
      sharedGaps,
      sharedGapKeys: new Set(sharedGaps.map((g) => g.key)),
    };
  }, [selectedItems]);

  function toggleItem(id: string) {
    setNotice(null);
    setSelectedIds((prev) => {
      if (prev.includes(id)) {
        return prev.filter((itemId) => itemId !== id);
      }
      if (prev.length >= MAX_SELECTED) {
        setNotice(`Можно сравнить максимум ${MAX_SELECTED} вакансии.`);
        return prev;
      }
      return [...prev, id];
    });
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
        setSelectedIds(updated.slice(0, MAX_SELECTED).map((item) => item.id));
        setNotice(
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
    setSelectedIds(updated.slice(0, MAX_SELECTED).map((item) => item.id));
    setNotice(
      `Загружено демо-вакансий: ${imported}` +
        (telemetryAdded > 0
          ? `, демо-логов телеметрии: ${telemetryAdded}.`
          : ".")
    );
  }

  async function handleCopyMarkdownTable() {
    if (selectedItems.length < 2) return;

    const escapeCell = (text: string) =>
      text.replace(/\|/g, "\\|").replace(/\n+/g, "; ");

    const header = [
      "Параметр",
      ...selectedItems.map((item) =>
        escapeCell(`${item.result.roleTitle} (${item.result.companyName})`)
      ),
    ];
    const separator = header.map(() => "---");

    const rows: string[][] = [
      [
        "Вердикт",
        ...selectedItems.map(
          (item) => VERDICT_META[resolveVerdict(item.result.verdict)].label
        ),
      ],
      [
        "Совпадение",
        ...selectedItems.map((item) => `${resolveScore(item.result)}%`),
      ],
      [
        "Статус",
        ...selectedItems.map((item) => STATUS_LABELS[item.status ?? "draft"]),
      ],
      [
        "Интервью",
        ...selectedItems.map((item) =>
          item.lastInterview ? `${item.lastInterview.averageScore}/100` : "—"
        ),
      ],
      [
        "Красные флаги",
        ...selectedItems.map((item) => {
          const flags = getRedFlags(item.result);
          return flags.length > 0 ? escapeCell(flags.join(", ")) : "Нет";
        }),
      ],
      [
        "Пробелы",
        ...selectedItems.map((item) => {
          const gaps = Array.isArray(item.result.gaps) ? item.result.gaps : [];
          return gaps.length > 0 ? escapeCell(gaps.join(", ")) : "Нет";
        }),
      ],
    ];

    const lines = [
      "# Сравнение вакансий",
      "",
      `| ${header.join(" | ")} |`,
      `| ${separator.join(" | ")} |`,
      ...rows.map((row) => `| ${row.join(" | ")} |`),
    ];

    if (insights.sharedGaps.length > 0) {
      lines.push(
        "",
        "## Общие пробелы",
        ...insights.sharedGaps.map(
          (g) => `- ${g.label} (${g.count}/${selectedItems.length})`
        )
      );
    }

    try {
      await navigator.clipboard.writeText(lines.join("\n"));
      setCopiedMd(true);
      setTimeout(() => setCopiedMd(false), 1800);
    } catch {
      setCopiedMd(false);
    }
  }

  return (
    <main className="mx-auto max-w-6xl px-4 py-8">
      <div className="mb-6 flex flex-wrap items-center justify-between gap-4">
        <div>
          <Link
            href="/tracker"
            className="mb-2 inline-flex items-center gap-1.5 text-xs text-zinc-400 hover:text-zinc-200"
          >
            <ArrowLeft className="h-3.5 w-3.5" />
            Назад в трекер
          </Link>
          <h1 className="text-xl font-bold tracking-tight text-zinc-100">
            Сравнение вакансий
          </h1>
          <p className="text-sm text-zinc-400">
            Сопоставление 2–3 сохранённых разборов без повторных запросов к ИИ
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

          {selectedItems.length >= 2 && (
            <button
              type="button"
              onClick={() => void handleCopyMarkdownTable()}
              className="inline-flex items-center gap-1.5 rounded-lg border border-zinc-700 bg-zinc-950 px-3 py-2 text-xs font-medium text-zinc-200 transition hover:bg-zinc-800"
            >
              {copiedMd ? (
                <>
                  <Check className="h-3.5 w-3.5 text-emerald-400" />
                  Таблица скопирована
                </>
              ) : (
                <>
                  <FileText className="h-3.5 w-3.5" />
                  Копировать Markdown
                </>
              )}
            </button>
          )}
        </div>
      </div>

      {storageError && (
        <p className="mb-4 rounded-lg border border-rose-500/40 bg-rose-500/10 px-3 py-2 text-xs text-rose-300">
          {storageError}
        </p>
      )}

      {notice && (
        <p className="mb-4 rounded-lg border border-emerald-500/30 bg-emerald-500/10 px-3 py-2 text-xs text-emerald-300">
          {notice}
        </p>
      )}

      {isStorageLoading ? (
        <div className="rounded-xl border border-zinc-800 bg-zinc-900/40 p-10 text-center text-sm text-zinc-400">
          Загрузка вакансий для сравнения...
        </div>
      ) : items.length < 2 ? (
        <div className="rounded-xl border border-dashed border-zinc-800 bg-zinc-900/30 p-10 text-center">
          <p className="text-sm font-medium text-zinc-200">
            Для сравнения нужно минимум 2 сохранённые вакансии
          </p>
          <p className="mt-1 text-xs text-zinc-500">
            Проверь вакансии в анализаторе или загрузи демонстрационный набор.
          </p>
          <div className="mt-4 flex flex-wrap items-center justify-center gap-2">
            <button
              type="button"
              onClick={() => void handleLoadDemo()}
              className="rounded-lg border border-amber-500/40 bg-amber-500/10 px-4 py-2 text-xs font-semibold text-amber-300 transition hover:bg-amber-500/20"
            >
              Загрузить демо-данные
            </button>
            <Link
              href="/check"
              className="inline-flex items-center gap-1.5 rounded-lg bg-emerald-500 px-4 py-2 text-xs font-semibold text-zinc-950 hover:bg-emerald-400"
            >
              Перейти в анализатор
              <ArrowRight className="h-3.5 w-3.5" />
            </Link>
          </div>
        </div>
      ) : (
        <>
          {/* Панель выбора вакансий */}
          <section className="mb-5 rounded-xl border border-zinc-800 bg-zinc-900/60 p-4">
            <div className="mb-2.5 flex flex-wrap items-center justify-between gap-2 text-xs">
              <span className="font-semibold text-zinc-200">
                Выбери вакансии для сравнения
              </span>
              <span className="text-zinc-400">
                Выбрано:{" "}
                <strong className="text-emerald-300">
                  {selectedIds.length}/{MAX_SELECTED}
                </strong>
              </span>
            </div>

            <div className="flex flex-wrap gap-2">
              {items.map((item) => {
                const isSelected = selectedIds.includes(item.id);
                const disabled =
                  !isSelected && selectedIds.length >= MAX_SELECTED;
                const score = resolveScore(item.result);

                return (
                  <button
                    key={item.id}
                    type="button"
                    onClick={() => toggleItem(item.id)}
                    disabled={disabled}
                    className={`rounded-lg border px-3 py-1.5 text-left text-xs transition ${
                      isSelected
                        ? "border-emerald-500/60 bg-emerald-500/15 text-emerald-200"
                        : "border-zinc-700 bg-zinc-950 text-zinc-300 hover:border-zinc-500 disabled:cursor-not-allowed disabled:opacity-40"
                    }`}
                  >
                    <span className="font-semibold">
                      {item.result.roleTitle || "Роль не указана"}
                    </span>
                    <span className="ml-1.5 text-zinc-400">
                      · {item.result.companyName || "—"} ({score}%)
                    </span>
                  </button>
                );
              })}
            </div>
          </section>

          {selectedItems.length < 2 ? (
            <div className="rounded-xl border border-dashed border-zinc-800 p-8 text-center text-xs text-zinc-400">
              Отметь ещё минимум одну вакансию сверху, чтобы построить таблицу
              сравнения.
            </div>
          ) : (
            <>
              {/* Быстрые выводы */}
              <div className="mb-5 grid gap-3 md:grid-cols-3">
                <div className="rounded-xl border border-zinc-800 bg-zinc-900/60 p-3.5">
                  <p className="text-[11px] uppercase tracking-wide text-zinc-500">
                    Лучшее совпадение
                  </p>
                  {(() => {
                    const best = selectedItems.find(
                      (item) => item.id === insights.bestScoreId
                    );
                    return (
                      <p className="mt-1 text-sm font-semibold text-emerald-300">
                        {best
                          ? `${best.result.roleTitle} (${insights.bestScore}%)`
                          : "—"}
                      </p>
                    );
                  })()}
                </div>

                <div className="rounded-xl border border-zinc-800 bg-zinc-900/60 p-3.5">
                  <p className="text-[11px] uppercase tracking-wide text-zinc-500">
                    Меньше красных флагов
                  </p>
                  {(() => {
                    const safest = selectedItems.find(
                      (item) => item.id === insights.fewestFlagsId
                    );
                    return (
                      <p className="mt-1 text-sm font-semibold text-zinc-100">
                        {safest
                          ? `${safest.result.companyName} (${insights.fewestFlagsCount})`
                          : "—"}
                      </p>
                    );
                  })()}
                </div>

                <div className="rounded-xl border border-zinc-800 bg-zinc-900/60 p-3.5">
                  <p className="text-[11px] uppercase tracking-wide text-zinc-500">
                    Общие пробелы (приоритет)
                  </p>
                  {insights.sharedGaps.length > 0 ? (
                    <ul className="mt-1 space-y-1 text-xs text-amber-300">
                      {insights.sharedGaps.map((gap) => (
                        <li key={gap.key}>
                          • {gap.label}{" "}
                          <span className="text-zinc-500">
                            ({gap.count}/{selectedItems.length})
                          </span>
                        </li>
                      ))}
                    </ul>
                  ) : (
                    <p className="mt-1 text-xs text-zinc-400">
                      Точных пересечений нет — пробелы уникальны.
                    </p>
                  )}
                </div>
              </div>

              {/* Сводная таблица */}
              <div className="overflow-x-auto rounded-2xl border border-zinc-800 bg-zinc-900/60">
                <table className="w-full min-w-[680px] border-collapse text-left text-xs">
                  <thead>
                    <tr className="border-b border-zinc-800 bg-zinc-950/70">
                      <th className="w-40 px-4 py-3 font-semibold uppercase tracking-wide text-zinc-500">
                        Критерий
                      </th>
                      {selectedItems.map((item) => (
                        <th key={item.id} className="px-4 py-3 align-top">
                          <p className="text-[11px] font-medium text-zinc-400">
                            {item.result.companyName || "Компания не указана"}
                          </p>
                          <p className="mt-0.5 text-sm font-bold text-zinc-100">
                            {item.result.roleTitle || "Роль не указана"}
                          </p>
                        </th>
                      ))}
                    </tr>
                  </thead>

                  <tbody className="divide-y divide-zinc-800">
                    <tr>
                      <td className="px-4 py-3 font-medium text-zinc-400">
                        Вердикт
                      </td>
                      {selectedItems.map((item) => {
                        const verdict =
                          VERDICT_META[resolveVerdict(item.result.verdict)];
                        const VerdictIcon = verdict.Icon;
                        return (
                          <td key={item.id} className="px-4 py-3">
                            <span
                              className={`inline-flex items-center gap-1 rounded-full border px-2.5 py-0.5 text-[11px] font-semibold ${verdict.className}`}
                            >
                              <VerdictIcon className="h-3 w-3" />
                              {verdict.label}
                            </span>
                          </td>
                        );
                      })}
                    </tr>

                    <tr>
                      <td className="px-4 py-3 font-medium text-zinc-400">
                        Совпадение
                      </td>
                      {selectedItems.map((item) => {
                        const score = resolveScore(item.result);
                        const isBest = item.id === insights.bestScoreId;
                        return (
                          <td key={item.id} className="px-4 py-3">
                            <div className="flex items-center gap-2">
                              <span
                                className={`text-sm font-bold ${
                                  isBest ? "text-emerald-300" : "text-zinc-200"
                                }`}
                              >
                                {score}%
                              </span>
                              {isBest && (
                                <span className="rounded bg-emerald-500/15 px-1.5 py-0.5 text-[10px] font-semibold text-emerald-300">
                                  лучший
                                </span>
                              )}
                            </div>
                            <div className="mt-1.5 h-1.5 w-full overflow-hidden rounded-full bg-zinc-800">
                              <div
                                className="h-full rounded-full bg-emerald-500"
                                style={{ width: `${score}%` }}
                              />
                            </div>
                          </td>
                        );
                      })}
                    </tr>

                    <tr>
                      <td className="px-4 py-3 font-medium text-zinc-400">
                        Статус
                      </td>
                      {selectedItems.map((item) => (
                        <td key={item.id} className="px-4 py-3 text-zinc-200">
                          {STATUS_LABELS[item.status ?? "draft"]}
                        </td>
                      ))}
                    </tr>

                    <tr>
                      <td className="px-4 py-3 font-medium text-zinc-400">
                        Интервью
                      </td>
                      {selectedItems.map((item) => (
                        <td key={item.id} className="px-4 py-3">
                          {item.lastInterview ? (
                            <Link
                              href={`/interview/${item.id}`}
                              className="inline-flex items-center gap-1 rounded-full border border-sky-500/40 bg-sky-500/10 px-2.5 py-0.5 font-semibold text-sky-300 hover:bg-sky-500/20"
                            >
                              <GraduationCap className="h-3 w-3" />
                              {item.lastInterview.averageScore}/100
                            </Link>
                          ) : (
                            <Link
                              href={`/interview/${item.id}`}
                              className="text-zinc-400 underline decoration-zinc-700 hover:text-emerald-300"
                            >
                              Пройти интервью
                            </Link>
                          )}
                        </td>
                      ))}
                    </tr>

                    <tr>
                      <td className="px-4 py-3 align-top font-medium text-zinc-400">
                        <span className="inline-flex items-center gap-1">
                          <ShieldAlert className="h-3.5 w-3.5 text-rose-400" />
                          Красные флаги
                        </span>
                      </td>
                      {selectedItems.map((item) => {
                        const flags = getRedFlags(item.result);
                        return (
                          <td key={item.id} className="px-4 py-3 align-top">
                            {flags.length > 0 ? (
                              <ul className="space-y-1 text-rose-200">
                                {flags.map((flag, i) => (
                                  <li key={i} className="flex gap-1.5">
                                    <span className="text-rose-400">!</span>
                                    <span>{flag}</span>
                                  </li>
                                ))}
                              </ul>
                            ) : (
                              <span className="text-emerald-400/90">
                                Не выявлены
                              </span>
                            )}
                          </td>
                        );
                      })}
                    </tr>

                    <tr>
                      <td className="px-4 py-3 align-top font-medium text-zinc-400">
                        <span className="inline-flex items-center gap-1">
                          <Sparkles className="h-3.5 w-3.5 text-emerald-400" />
                          Сильные стороны
                        </span>
                      </td>
                      {selectedItems.map((item) => {
                        const strengths = Array.isArray(item.result.strengths)
                          ? item.result.strengths
                          : [];
                        return (
                          <td key={item.id} className="px-4 py-3 align-top">
                            {strengths.length > 0 ? (
                              <ul className="space-y-1 text-zinc-300">
                                {strengths.map((s, i) => (
                                  <li key={i} className="flex gap-1.5">
                                    <span className="text-emerald-400">•</span>
                                    <span>{s}</span>
                                  </li>
                                ))}
                              </ul>
                            ) : (
                              <span className="text-zinc-500">—</span>
                            )}
                          </td>
                        );
                      })}
                    </tr>

                    <tr>
                      <td className="px-4 py-3 align-top font-medium text-zinc-400">
                        <span className="inline-flex items-center gap-1">
                          <AlertTriangle className="h-3.5 w-3.5 text-amber-400" />
                          Пробелы
                        </span>
                      </td>
                      {selectedItems.map((item) => {
                        const gaps = Array.isArray(item.result.gaps)
                          ? item.result.gaps
                          : [];
                        return (
                          <td key={item.id} className="px-4 py-3 align-top">
                            {gaps.length > 0 ? (
                              <ul className="space-y-1 text-zinc-300">
                                {gaps.map((g, i) => {
                                  const isShared = insights.sharedGapKeys.has(
                                    normalizeGapKey(g)
                                  );
                                  return (
                                    <li key={i} className="flex gap-1.5">
                                      <span className="text-amber-400">•</span>
                                      <span>
                                        {g}
                                        {isShared && (
                                          <span className="ml-1.5 rounded bg-amber-500/20 px-1 py-0.5 text-[10px] font-semibold text-amber-300">
                                            общий
                                          </span>
                                        )}
                                      </span>
                                    </li>
                                  );
                                })}
                              </ul>
                            ) : (
                              <span className="text-zinc-500">—</span>
                            )}
                          </td>
                        );
                      })}
                    </tr>

                    <tr>
                      <td className="px-4 py-3 font-medium text-zinc-400">
                        Модель / время
                      </td>
                      {selectedItems.map((item) => (
                        <td
                          key={item.id}
                          className="px-4 py-3 text-[11px] text-zinc-400"
                        >
                          {item.result.meta?.model ? (
                            <>
                              <span className="text-zinc-200">
                                {item.result.meta.model}
                              </span>
                              {` · ${item.result.meta.durationMs} мс`}
                              {item.result.meta.fallbackUsed && (
                                <span className="ml-1 text-amber-300">
                                  (фолбэк)
                                </span>
                              )}
                            </>
                          ) : (
                            "—"
                          )}
                        </td>
                      ))}
                    </tr>
                  </tbody>
                </table>
              </div>
            </>
          )}
        </>
      )}
    </main>
  );
}