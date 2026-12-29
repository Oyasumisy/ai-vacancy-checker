"use client";

import { useEffect, useRef, useState } from "react";
import Link from "next/link";
import {
  AlertTriangle,
  Check,
  CheckCircle2,
  Copy,
  FileText,
  GraduationCap,
  HelpCircle,
  Loader2,
  RefreshCw,
  ShieldAlert,
  Sparkles,
  XCircle,
} from "lucide-react";
import {
  loadCloudProfileState,
  updateCloudHistoryCoverLetter,
} from "@/lib/cloudStorage";
import {
  loadProfile,
  recordTelemetry,
  updateHistoryCoverLetter,
} from "@/lib/storage";
import type {
  AnalysisMeta,
  AnalysisResult,
  LetterFormat,
  LetterLanguage,
  UserProfile,
} from "@/types/vacancy";

type LetterTone = "professional" | "friendly" | "concise";

interface ResultCardProps {
  result: AnalysisResult;
  meta?: Partial<AnalysisMeta> | null;
  historyId?: string | null;
  profile?: UserProfile | null;
  isCloud?: boolean;
  onLetterUpdated?: (coverLetter: string, historyId?: string | null) => void;
}

const VERDICT_META = {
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
} as const;

type VerdictKey = keyof typeof VERDICT_META;

const LETTER_TIMEOUT_MS = 25_000;

function resolveVerdict(verdict: unknown) {
  if (typeof verdict === "string") {
    const normalized = verdict.toLowerCase().trim() as VerdictKey;
    if (normalized in VERDICT_META) {
      return VERDICT_META[normalized];
    }
  }
  return VERDICT_META.maybe;
}

function resolveFitScore(result: AnalysisResult): number {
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

export function ResultCard({
  result,
  meta,
  historyId,
  profile,
  isCloud = false,
  onLetterUpdated,
}: ResultCardProps) {
  const [copiedLetter, setCopiedLetter] = useState(false);
  const [copiedMd, setCopiedMd] = useState(false);

  const [coverLetter, setCoverLetter] = useState(result.coverLetter || "");
  const [showLetterControls, setShowLetterControls] = useState(false);
  const [letterLang, setLetterLang] = useState<LetterLanguage>("auto");
  const [letterFormat, setLetterFormat] = useState<LetterFormat>("full");
  const [letterTone, setLetterTone] = useState<LetterTone>("professional");
  const [isRegenerating, setIsRegenerating] = useState(false);
  const [letterError, setLetterError] = useState<string | null>(null);
  const [letterMeta, setLetterMeta] = useState<AnalysisMeta | null>(null);

  const letterControllerRef = useRef<AbortController | null>(null);

  useEffect(() => {
    letterControllerRef.current?.abort();
    letterControllerRef.current = null;
    setCoverLetter(result.coverLetter || "");
    setLetterError(null);
    setLetterMeta(null);
    setIsRegenerating(false);

    return () => {
      letterControllerRef.current?.abort();
    };
  }, [historyId, result.coverLetter]);

  const verdictMeta = resolveVerdict(result.verdict);
  const VerdictIcon = verdictMeta.Icon;
  const fitScore = resolveFitScore(result);
  const resolvedMeta = letterMeta ?? meta ?? result.meta ?? null;

  const strengths = Array.isArray(result.strengths) ? result.strengths : [];
  const gaps = Array.isArray(result.gaps) ? result.gaps : [];
  const redFlagsRaw = (result as AnalysisResult & { redFlags?: unknown }).redFlags;
  const redFlags = Array.isArray(redFlagsRaw)
    ? redFlagsRaw.map((entry) => String(entry).trim()).filter(Boolean)
    : [];
  const questionsForHr = Array.isArray(result.questionsForHr)
    ? result.questionsForHr
    : [];

  async function handleCopyLetter() {
    if (!coverLetter) return;
    try {
      await navigator.clipboard.writeText(coverLetter);
      setCopiedLetter(true);
      setTimeout(() => setCopiedLetter(false), 1800);
    } catch {
      setCopiedLetter(false);
    }
  }

  async function handleCopyMarkdown() {
    const lines: string[] = [
      `# ${result.roleTitle || "Вакансия"} — ${result.companyName || "Компания не указана"}`,
      "",
      `**Вердикт:** ${verdictMeta.label} | **Совпадение:** ${fitScore}%`,
    ];

    if (result.summary) {
      lines.push("", `> ${result.summary}`);
    }

    if (strengths.length > 0) {
      lines.push("", "## Сильные стороны", ...strengths.map((s) => `- ${s}`));
    }

    if (gaps.length > 0) {
      lines.push("", "## Пробелы и риски", ...gaps.map((g) => `- ${g}`));
    }

    if (redFlags.length > 0) {
      lines.push("", "## Красные флаги", ...redFlags.map((f) => `- ⚠️ ${f}`));
    }

    if (questionsForHr.length > 0) {
      lines.push(
        "",
        "## Вопросы для HR / интервью",
        ...questionsForHr.map((q, i) => `${i + 1}. ${q}`)
      );
    }

    if (coverLetter) {
      lines.push("", "## Сопроводительное письмо", "", coverLetter);
    }

    try {
      await navigator.clipboard.writeText(lines.join("\n"));
      setCopiedMd(true);
      setTimeout(() => setCopiedMd(false), 1800);
    } catch {
      setCopiedMd(false);
    }
  }

  async function handleRegenerateLetter() {
    if (letterControllerRef.current) {
      letterControllerRef.current.abort();
    }

    const activeCloud = Boolean(isCloud);
    const targetHistoryId = historyId;
    const controller = new AbortController();
    letterControllerRef.current = controller;
    let didTimeout = false;
    let fetchStarted = false;
    let timeoutId: ReturnType<typeof setTimeout> | null = null;
    const reqStart = Date.now();
    let httpStatus: number | null = null;

    setIsRegenerating(true);
    setLetterError(null);

    try {
      let activeProfile: UserProfile | null =
        profile !== undefined ? profile : null;

      if (profile === undefined) {
        if (activeCloud) {
          const cloudState = await loadCloudProfileState();
          if (controller.signal.aborted) return;
          activeProfile = cloudState.profile;
        } else {
          activeProfile = loadProfile();
        }
      }

      if (!activeProfile || activeProfile.skills.trim().length < 2) {
        setLetterError(
          "Сначала заполни навыки в профиле на странице «Анализатор» (/check)."
        );
        return;
      }

      timeoutId = setTimeout(() => {
        didTimeout = true;
        controller.abort();
      }, LETTER_TIMEOUT_MS);

      fetchStarted = true;
      const res = await fetch("/api/letter", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        signal: controller.signal,
        body: JSON.stringify({
          roleTitle: result.roleTitle?.trim() || "Вакансия",
          companyName: result.companyName?.trim() || "Компания",
          strengths,
          gaps,
          profile: activeProfile,
          letterSettings: {
            language: letterLang,
            format: letterFormat,
          },
          tone: letterTone,
        }),
      });

      httpStatus = res.status;

      const rawText = await res.text();
      let data: unknown = null;
      try {
        data = rawText ? JSON.parse(rawText) : null;
      } catch {
        throw new Error(
          `Сервер вернул не JSON (HTTP ${res.status}). Проверь /api/letter.`
        );
      }

      if (!res.ok) {
        const errMsg =
          data &&
          typeof data === "object" &&
          "error" in data &&
          typeof data.error === "string"
            ? data.error
            : `Не удалось перегенерировать письмо (HTTP ${res.status}).`;
        throw new Error(errMsg);
      }

      const payload = data as { coverLetter: string; meta?: AnalysisMeta };
      setCoverLetter(payload.coverLetter);

      if (payload.meta) {
        setLetterMeta(payload.meta);
        recordTelemetry({
          endpoint: "letter",
          model: payload.meta.model,
          durationMs: payload.meta.durationMs,
          ok: true,
          attempts: payload.meta.attempts,
          fallbackUsed: payload.meta.fallbackUsed,
        });
      }

      if (activeCloud) {
        if (onLetterUpdated) {
          onLetterUpdated(payload.coverLetter, targetHistoryId);
        } else if (targetHistoryId) {
          await updateCloudHistoryCoverLetter(
            targetHistoryId,
            payload.coverLetter
          );
        }
      } else {
        if (targetHistoryId) {
          updateHistoryCoverLetter(targetHistoryId, payload.coverLetter);
        }
        onLetterUpdated?.(payload.coverLetter, targetHistoryId);
      }
    } catch (err) {
      if (controller.signal.aborted && !didTimeout) {
        return;
      }

      if (fetchStarted) {
        recordTelemetry({
          endpoint: "letter",
          model: "unknown",
          durationMs: Date.now() - reqStart,
          ok: false,
          errorCode: didTimeout
            ? "TIMEOUT"
            : httpStatus !== null
              ? String(httpStatus)
              : "CLIENT",
        });
      }

      if (didTimeout) {
        setLetterError(
          "Генерация заняла слишком много времени (таймаут 25 сек)."
        );
      } else {
        setLetterError(
          err instanceof Error
            ? err.message
            : "Ошибка при генерации нового письма."
        );
      }
    } finally {
      if (timeoutId) clearTimeout(timeoutId);
      if (letterControllerRef.current === controller) {
        letterControllerRef.current = null;
        setIsRegenerating(false);
      }
    }
  }

  return (
    <article className="space-y-5 rounded-2xl border border-zinc-800 bg-zinc-900/70 p-5">
      <div className="flex flex-wrap items-start justify-between gap-3 border-b border-zinc-800 pb-4">
        <div>
          <p className="text-xs font-medium text-zinc-400">
            {result.companyName || "Компания не указана"}
          </p>
          <h2 className="mt-0.5 text-lg font-bold text-zinc-100">
            {result.roleTitle || "Роль не указана"}
          </h2>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <button
            type="button"
            onClick={() => void handleCopyMarkdown()}
            className="inline-flex items-center gap-1.5 rounded-lg border border-zinc-700 bg-zinc-950 px-2.5 py-1 text-xs font-medium text-zinc-200 transition hover:bg-zinc-800"
          >
            {copiedMd ? (
              <>
                <Check className="h-3.5 w-3.5 text-emerald-400" />
                Markdown готов
              </>
            ) : (
              <>
                <FileText className="h-3.5 w-3.5" />
                Markdown
              </>
            )}
          </button>

          <span
            className={`inline-flex items-center gap-1.5 rounded-full border px-3 py-1 text-xs font-semibold ${verdictMeta.className}`}
          >
            <VerdictIcon className="h-3.5 w-3.5" />
            {verdictMeta.label}
          </span>
        </div>
      </div>

      {result.summary && (
        <p className="rounded-xl border border-zinc-800 bg-zinc-950/60 px-3.5 py-2.5 text-xs leading-relaxed text-zinc-300">
          {result.summary}
        </p>
      )}

      <div className="space-y-2">
        <div className="flex items-center justify-between text-xs">
          <span className="font-medium text-zinc-300">
            Совпадение с профилем
          </span>
          <span className="font-semibold text-emerald-300">{fitScore}%</span>
        </div>
        <div className="h-2 w-full overflow-hidden rounded-full bg-zinc-800">
          <div
            className="h-full rounded-full bg-emerald-500 transition-all"
            style={{ width: `${fitScore}%` }}
          />
        </div>
      </div>

      <div className="grid gap-4 sm:grid-cols-2">
        <section className="rounded-xl border border-zinc-800 bg-zinc-950/70 p-3.5">
          <h3 className="flex items-center gap-1.5 text-xs font-semibold uppercase tracking-wide text-emerald-400">
            <Sparkles className="h-3.5 w-3.5" />
            Сильные стороны
          </h3>
          {strengths.length > 0 ? (
            <ul className="mt-2.5 space-y-1.5 text-xs text-zinc-300">
              {strengths.map((item, idx) => (
                <li key={idx} className="flex gap-2">
                  <span className="text-emerald-400">•</span>
                  <span>{item}</span>
                </li>
              ))}
            </ul>
          ) : (
            <p className="mt-2 text-xs text-zinc-500">Не выделены.</p>
          )}
        </section>

        <section className="rounded-xl border border-zinc-800 bg-zinc-950/70 p-3.5">
          <h3 className="flex items-center gap-1.5 text-xs font-semibold uppercase tracking-wide text-amber-400">
            <AlertTriangle className="h-3.5 w-3.5" />
            Пробелы и риски
          </h3>
          {gaps.length > 0 ? (
            <ul className="mt-2.5 space-y-1.5 text-xs text-zinc-300">
              {gaps.map((item, idx) => (
                <li key={idx} className="flex gap-2">
                  <span className="text-amber-400">•</span>
                  <span>{item}</span>
                </li>
              ))}
            </ul>
          ) : (
            <p className="mt-2 text-xs text-zinc-500">Критичных пробелов нет.</p>
          )}
        </section>
      </div>

      {redFlags.length > 0 && (
        <section className="rounded-xl border border-rose-500/30 bg-rose-500/10 p-3.5">
          <h3 className="flex items-center gap-1.5 text-xs font-semibold uppercase tracking-wide text-rose-300">
            <ShieldAlert className="h-3.5 w-3.5" />
            Красные флаги вакансии
          </h3>
          <ul className="mt-2 space-y-1 text-xs text-rose-100">
            {redFlags.map((flag, idx) => (
              <li key={idx} className="flex gap-2">
                <span className="text-rose-400">!</span>
                <span>{flag}</span>
              </li>
            ))}
          </ul>
        </section>
      )}

      {questionsForHr.length > 0 && (
        <section className="rounded-xl border border-zinc-800 bg-zinc-950/70 p-3.5">
          <h3 className="text-xs font-semibold uppercase tracking-wide text-sky-300">
            Вопросы для HR / интервью
          </h3>
          <ul className="mt-2.5 space-y-1.5 text-xs text-zinc-300">
            {questionsForHr.map((question, idx) => (
              <li key={idx} className="flex gap-2">
                <span className="font-semibold text-sky-400">{idx + 1}.</span>
                <span>{question}</span>
              </li>
            ))}
          </ul>
        </section>
      )}

      <section className="rounded-xl border border-zinc-800 bg-zinc-950/70 p-3.5">
        <div className="mb-2 flex flex-wrap items-center justify-between gap-2">
          <h3 className="text-xs font-semibold uppercase tracking-wide text-zinc-300">
            Сопроводительное письмо
          </h3>
          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={() => setShowLetterControls((prev) => !prev)}
              className="inline-flex items-center gap-1.5 rounded-lg border border-zinc-700 bg-zinc-900 px-2.5 py-1 text-xs font-medium text-zinc-200 transition hover:border-emerald-500/50 hover:text-emerald-300"
            >
              <RefreshCw className="h-3.5 w-3.5" />
              Пересобрать
            </button>
            <button
              type="button"
              onClick={() => void handleCopyLetter()}
              className="inline-flex items-center gap-1.5 rounded-lg border border-zinc-700 bg-zinc-900 px-2.5 py-1 text-xs font-medium text-zinc-200 transition hover:bg-zinc-800"
            >
              {copiedLetter ? (
                <>
                  <Check className="h-3.5 w-3.5 text-emerald-400" />
                  Скопировано
                </>
              ) : (
                <>
                  <Copy className="h-3.5 w-3.5" />
                  Копировать
                </>
              )}
            </button>
          </div>
        </div>

        {showLetterControls && (
          <div className="mb-3 flex flex-wrap items-center gap-2 rounded-lg border border-zinc-800 bg-zinc-900/70 p-2.5">
            <select
              value={letterLang}
              onChange={(e) => setLetterLang(e.target.value as LetterLanguage)}
              className="rounded-md border border-zinc-700 bg-zinc-950 px-2 py-1 text-xs text-zinc-200 focus:border-emerald-500 focus:outline-none"
            >
              <option value="auto">Язык: авто</option>
              <option value="ru">Русский</option>
              <option value="uk">Українська</option>
              <option value="en">English</option>
            </select>

            <select
              value={letterFormat}
              onChange={(e) => setLetterFormat(e.target.value as LetterFormat)}
              className="rounded-md border border-zinc-700 bg-zinc-950 px-2 py-1 text-xs text-zinc-200 focus:border-emerald-500 focus:outline-none"
            >
              <option value="short">Короткое</option>
              <option value="full">Полное</option>
            </select>

            <select
              value={letterTone}
              onChange={(e) => setLetterTone(e.target.value as LetterTone)}
              className="rounded-md border border-zinc-700 bg-zinc-950 px-2 py-1 text-xs text-zinc-200 focus:border-emerald-500 focus:outline-none"
            >
              <option value="professional">Деловой тон</option>
              <option value="friendly">Живой тон</option>
              <option value="concise">Сухо по делу</option>
            </select>

            <button
              type="button"
              onClick={() => void handleRegenerateLetter()}
              disabled={isRegenerating}
              className="ml-auto inline-flex items-center gap-1.5 rounded-md bg-emerald-500 px-3 py-1 text-xs font-semibold text-zinc-950 transition hover:bg-emerald-400 disabled:opacity-50"
            >
              {isRegenerating ? (
                <>
                  <Loader2 className="h-3.5 w-3.5 animate-spin" />
                  Генерирую...
                </>
              ) : (
                "Обновить письмо"
              )}
            </button>
          </div>
        )}

        {letterError && (
          <p className="mb-2 rounded-lg border border-rose-500/40 bg-rose-500/10 px-2.5 py-1.5 text-xs text-rose-300">
            {letterError}
          </p>
        )}

        <p className="whitespace-pre-wrap text-xs leading-relaxed text-zinc-200">
          {coverLetter || "Письмо не сформировано."}
        </p>
      </section>

      <div className="flex flex-wrap items-center justify-between gap-3 border-t border-zinc-800 pt-3 text-xs text-zinc-400">
        <div>
          {resolvedMeta?.model && (
            <span>
              Модель:{" "}
              <strong className="text-zinc-200">{resolvedMeta.model}</strong>
              {typeof resolvedMeta.durationMs === "number" &&
                ` · ${resolvedMeta.durationMs} мс`}
              {typeof resolvedMeta.attempts === "number" &&
                resolvedMeta.attempts > 1 &&
                ` · попыток: ${resolvedMeta.attempts}`}
              {resolvedMeta.fallbackUsed && (
                <span className="ml-1.5 text-amber-300">(фолбэк)</span>
              )}
            </span>
          )}
        </div>

        <div className="flex items-center gap-2">
          {historyId && (
            <Link
              href={`/interview/${historyId}`}
              className="inline-flex items-center gap-1.5 rounded-lg border border-emerald-500/40 bg-emerald-500/10 px-3 py-1.5 font-semibold text-emerald-300 transition hover:bg-emerald-500/20"
            >
              <GraduationCap className="h-3.5 w-3.5" />
              Тренировать собеседование
            </Link>
          )}
          <Link
            href="/tracker"
            className="rounded-lg border border-zinc-700 bg-zinc-900 px-3 py-1.5 font-medium text-zinc-200 transition hover:bg-zinc-800"
          >
            Открыть трекер
          </Link>
        </div>
      </div>
    </article>
  );
}