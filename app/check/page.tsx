"use client";

import { useEffect, useRef, useState } from "react";
import { Briefcase } from "lucide-react";
import { HistoryList } from "@/components/HistoryList";
import { ProfileForm } from "@/components/ProfileForm";
import { ResultCard } from "@/components/ResultCard";
import { VacancyInput } from "@/components/VacancyInput";
import {
  clearHistory,
  deleteHistoryItem,
  loadHistory,
  loadProfile,
  recordTelemetry,
  saveHistoryItem,
  saveProfile,
} from "@/lib/storage";
import type {
  AnalysisResult,
  HistoryItem,
  LetterSettings,
  UserProfile,
} from "@/types/vacancy";

const DEFAULT_PROFILE: UserProfile = {
  fullName: "",
  skills: "",
  experience: "",
  preferences: "только удалёнка, минимум созвонов",
};

const DEFAULT_LETTER_SETTINGS: LetterSettings = {
  language: "auto",
  format: "full",
};

const ANALYZE_TIMEOUT_MS = 30_000;

export default function CheckPage() {
  const [profile, setProfile] = useState<UserProfile>(DEFAULT_PROFILE);
  const [vacancyText, setVacancyText] = useState("");
  const [letterSettings, setLetterSettings] = useState<LetterSettings>(
    DEFAULT_LETTER_SETTINGS
  );
  const [result, setResult] = useState<AnalysisResult | null>(null);
  const [history, setHistory] = useState<HistoryItem[]>([]);
  const [activeHistoryId, setActiveHistoryId] = useState<string | null>(null);
  const [isLoading, setIsLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const activeControllerRef = useRef<AbortController | null>(null);

  useEffect(() => {
    const savedProfile = loadProfile();
    if (savedProfile) setProfile(savedProfile);
    setHistory(loadHistory());

    return () => {
      activeControllerRef.current?.abort();
    };
  }, []);

  function handleProfileChange(updated: UserProfile) {
    setProfile(updated);
    saveProfile(updated);
  }

  async function handleAnalyze() {
    setError(null);

    if (profile.skills.trim().length < 2) {
      setError("Укажи хотя бы пару навыков в профиле.");
      return;
    }

    if (vacancyText.trim().length < 20) {
      setError("Вставь полный текст вакансии (минимум 20 символов).");
      return;
    }

    if (activeControllerRef.current) {
      activeControllerRef.current.abort();
    }

    const controller = new AbortController();
    activeControllerRef.current = controller;
    let didTimeout = false;
    const reqStart = Date.now();
    let httpStatus: number | null = null;

    const timeoutId = setTimeout(() => {
      didTimeout = true;
      controller.abort();
    }, ANALYZE_TIMEOUT_MS);

    setIsLoading(true);
    try {
      const res = await fetch("/api/analyze", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        signal: controller.signal,
        body: JSON.stringify({ vacancyText, profile, letterSettings }),
      });

      httpStatus = res.status;

      const rawText = await res.text();
      let data: unknown = null;
      try {
        data = rawText ? JSON.parse(rawText) : null;
      } catch {
        throw new Error(
          `Сервер вернул не JSON (HTTP ${res.status}). Проверь /api/analyze и логи сервера.`
        );
      }

      if (!res.ok) {
        const errMsg =
          data &&
          typeof data === "object" &&
          "error" in data &&
          typeof data.error === "string"
            ? data.error
            : `Ошибка при анализе вакансии (HTTP ${res.status}).`;
        throw new Error(errMsg);
      }

      const analysis = data as AnalysisResult;
      if (analysis.meta) {
        recordTelemetry({
          endpoint: "analyze",
          model: analysis.meta.model,
          durationMs: analysis.meta.durationMs,
          ok: true,
          attempts: analysis.meta.attempts,
          fallbackUsed: analysis.meta.fallbackUsed,
        });
      }

      setResult(analysis);
      const updatedHistory = saveHistoryItem(vacancyText, analysis);
      setHistory(updatedHistory);
      setActiveHistoryId(updatedHistory[0]?.id ?? null);
    } catch (err) {
      if (controller.signal.aborted && !didTimeout) {
        return;
      }

      recordTelemetry({
        endpoint: "analyze",
        model: "unknown",
        durationMs: Date.now() - reqStart,
        ok: false,
        errorCode: didTimeout
          ? "TIMEOUT"
          : httpStatus !== null
            ? String(httpStatus)
            : "CLIENT",
      });

      if (didTimeout) {
        setError(
          "Анализ занял слишком много времени (таймаут 30 сек). Попробуй ещё раз."
        );
      } else {
        setError(
          err instanceof Error ? err.message : "Не удалось выполнить запрос."
        );
      }
    } finally {
      clearTimeout(timeoutId);
      if (activeControllerRef.current === controller) {
        activeControllerRef.current = null;
        setIsLoading(false);
      }
    }
  }

  function handleSelectHistory(item: HistoryItem) {
    setResult(item.result);
    setActiveHistoryId(item.id);
    setError(null);
  }

  function handleDeleteHistory(id: string) {
    const updated = deleteHistoryItem(id);
    setHistory(updated);
    if (activeHistoryId === id) {
      setActiveHistoryId(null);
      setResult(null);
    }
  }

  function handleClearHistory() {
    clearHistory();
    setHistory([]);
    setActiveHistoryId(null);
    setResult(null);
  }

  return (
    <div className="mx-auto max-w-6xl px-4 py-8">
      <div className="mb-6">
        <h1 className="text-xl font-bold tracking-tight text-zinc-100">
          Анализатор вакансий
        </h1>
        <p className="text-sm text-zinc-400">
          Разбор под профиль, красные флаги, вопросы к HR и генерация письма
        </p>
      </div>

      <main className="grid gap-6 lg:grid-cols-12">
        <div className="space-y-6 lg:col-span-5">
          <ProfileForm profile={profile} onChange={handleProfileChange} />
          <VacancyInput
            value={vacancyText}
            onChange={setVacancyText}
            letterSettings={letterSettings}
            onLetterSettingsChange={setLetterSettings}
            onAnalyze={handleAnalyze}
            isLoading={isLoading}
            error={error}
          />
          <HistoryList
            items={history}
            activeId={activeHistoryId}
            onSelect={handleSelectHistory}
            onDelete={handleDeleteHistory}
            onClearAll={handleClearHistory}
          />
        </div>

        <div className="lg:col-span-7">
          {result ? (
            <ResultCard
              result={result}
              meta={result.meta}
              historyId={activeHistoryId ?? undefined}
            />
          ) : (
            <div className="flex h-full min-h-[320px] flex-col items-center justify-center rounded-xl border border-dashed border-zinc-800 bg-zinc-900/30 p-8 text-center">
              <Briefcase className="mb-3 h-8 w-8 text-zinc-600" />
              <p className="text-sm font-medium text-zinc-300">
                Здесь появится разбор вакансии
              </p>
              <p className="mt-1 max-w-sm text-xs text-zinc-500">
                Заполни профиль, вставь текст вакансии и нажми «Проверить
                вакансию» — получишь вердикт, красные флаги и черновик письма.
              </p>
            </div>
          )}
        </div>
      </main>
    </div>
  );
}