"use client";

import { useEffect, useRef, useState } from "react";
import { Briefcase } from "lucide-react";
import { HistoryList } from "@/components/HistoryList";
import { ProfileForm } from "@/components/ProfileForm";
import { ResultCard } from "@/components/ResultCard";
import { VacancyInput } from "@/components/VacancyInput";
import {
  clearCloudHistory,
  deleteCloudHistoryItem,
  deleteCloudProfilePreset,
  loadCloudHistory,
  loadCloudProfileState,
  saveCloudProfile,
  saveCloudProfilePreset,
  updateCloudHistoryCoverLetter,
  upsertCloudHistoryItem,
} from "@/lib/cloudStorage";
import {
  clearHistory,
  deleteHistoryItem,
  deleteProfilePreset,
  loadHistory,
  loadProfile,
  loadProfilePresets,
  recordTelemetry,
  saveHistoryItem,
  saveProfile,
  saveProfilePreset,
} from "@/lib/storage";
import { useAuthMode } from "@/lib/useAuthMode";
import type {
  AnalysisResult,
  HistoryItem,
  LetterSettings,
  ProfilePreset,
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
const PROFILE_SAVE_DEBOUNCE_MS = 700;

function generateClientId(): string {
  return typeof crypto !== "undefined" && typeof crypto.randomUUID === "function"
    ? crypto.randomUUID()
    : `${Date.now()}-${Math.random().toString(36).slice(2, 8)}`;
}

export default function CheckPage() {
  const { userId, authReady, isCloud, syncVersion } = useAuthMode();

  const [profile, setProfile] = useState<UserProfile>(DEFAULT_PROFILE);
  const [presets, setPresets] = useState<ProfilePreset[]>([]);
  const [vacancyText, setVacancyText] = useState("");
  const [letterSettings, setLetterSettings] = useState<LetterSettings>(
    DEFAULT_LETTER_SETTINGS
  );
  const [result, setResult] = useState<AnalysisResult | null>(null);
  const [history, setHistory] = useState<HistoryItem[]>([]);
  const [activeHistoryId, setActiveHistoryId] = useState<string | null>(null);
  const [isLoading, setIsLoading] = useState(false);
  const [isStorageLoading, setIsStorageLoading] = useState(false);
  const [syncStatus, setSyncStatus] = useState<
    "idle" | "saving" | "saved" | "error"
  >("idle");
  const [storageError, setStorageError] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);

  const activeControllerRef = useRef<AbortController | null>(null);
  const profileRef = useRef<UserProfile>(DEFAULT_PROFILE);
  const activeUserIdRef = useRef<string | null>(null);
  const pendingProfileTimerRef = useRef<ReturnType<typeof setTimeout> | null>(
    null
  );
  const writeQueueRef = useRef<Promise<void>>(Promise.resolve());

  useEffect(() => {
    activeUserIdRef.current = userId;
  }, [userId]);

  useEffect(() => {
    return () => {
      activeControllerRef.current?.abort();
      if (pendingProfileTimerRef.current) {
        clearTimeout(pendingProfileTimerRef.current);
      }
    };
  }, []);

  useEffect(() => {
    if (!authReady) return;

    let active = true;
    const capturedUserId = userId;

    if (pendingProfileTimerRef.current) {
      clearTimeout(pendingProfileTimerRef.current);
      pendingProfileTimerRef.current = null;
    }

    async function hydrate() {
      setStorageError(null);
      setSyncStatus("idle");

      if (!isCloud) {
        const savedProfile = loadProfile() ?? DEFAULT_PROFILE;
        const savedPresets = loadProfilePresets();
        const savedHistory = loadHistory();

        if (!active) return;
        profileRef.current = savedProfile;
        setProfile(savedProfile);
        setPresets(savedPresets);
        setHistory(savedHistory);
        setActiveHistoryId((prev) =>
          prev && savedHistory.some((item) => item.id === prev) ? prev : null
        );
        setIsStorageLoading(false);
        return;
      }

      setIsStorageLoading(true);
      try {
        const [cloudProfileState, cloudHistory] = await Promise.all([
          loadCloudProfileState(),
          loadCloudHistory(),
        ]);

        if (!active || activeUserIdRef.current !== capturedUserId) return;
        const nextProfile = cloudProfileState.profile ?? DEFAULT_PROFILE;
        profileRef.current = nextProfile;
        setProfile(nextProfile);
        setPresets(cloudProfileState.presets);
        setHistory(cloudHistory);
        setActiveHistoryId((prev) =>
          prev && cloudHistory.some((item) => item.id === prev) ? prev : null
        );
      } catch (err) {
        if (!active || activeUserIdRef.current !== capturedUserId) return;
        setStorageError(
          err instanceof Error
            ? `Не удалось загрузить данные из облака: ${err.message}`
            : "Не удалось загрузить данные из облака."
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
      if (pendingProfileTimerRef.current) {
        clearTimeout(pendingProfileTimerRef.current);
        pendingProfileTimerRef.current = null;
      }
    };
  }, [authReady, isCloud, userId, syncVersion]);

  function handleProfileChange(updated: UserProfile) {
    profileRef.current = updated;
    setProfile(updated);

    if (!isCloud) {
      saveProfile(updated);
      return;
    }

    const capturedUserId = userId;
    if (pendingProfileTimerRef.current) {
      clearTimeout(pendingProfileTimerRef.current);
    }

    setSyncStatus("saving");
    pendingProfileTimerRef.current = setTimeout(() => {
      pendingProfileTimerRef.current = null;
      const taskPromise = writeQueueRef.current.then(async () => {
        if (activeUserIdRef.current !== capturedUserId) return;
        await saveCloudProfile(profileRef.current);
      });
      writeQueueRef.current = taskPromise.then(
        () => {
          if (activeUserIdRef.current === capturedUserId) {
            setSyncStatus("saved");
          }
        },
        (err) => {
          if (activeUserIdRef.current === capturedUserId) {
            setSyncStatus("error");
            setStorageError(
              err instanceof Error
                ? `Не удалось сохранить профиль: ${err.message}`
                : "Не удалось сохранить профиль."
            );
          }
        }
      );
    }, PROFILE_SAVE_DEBOUNCE_MS);
  }

  async function handleSavePreset(
    name: string,
    targetProfile: UserProfile,
    existingId?: string
  ): Promise<ProfilePreset[]> {
    if (!isCloud) {
      const updated = saveProfilePreset(name, targetProfile, existingId);
      setPresets(updated);
      return updated;
    }

    const capturedUserId = userId;
    if (pendingProfileTimerRef.current) {
      clearTimeout(pendingProfileTimerRef.current);
      pendingProfileTimerRef.current = null;
    }

    setSyncStatus("saving");
    const taskPromise = writeQueueRef.current.then(async () => {
      await saveCloudProfile(profileRef.current);
      return saveCloudProfilePreset(name, targetProfile, existingId);
    });
    writeQueueRef.current = taskPromise.then(
      () => undefined,
      () => undefined
    );

    try {
      const updated = await taskPromise;
      if (activeUserIdRef.current === capturedUserId) {
        setPresets(updated);
        setSyncStatus("saved");
      }
      return updated;
    } catch (err) {
      if (activeUserIdRef.current === capturedUserId) {
        setSyncStatus("error");
      }
      throw err;
    }
  }

  async function handleDeletePreset(id: string): Promise<ProfilePreset[]> {
    if (!isCloud) {
      const updated = deleteProfilePreset(id);
      setPresets(updated);
      return updated;
    }

    const capturedUserId = userId;
    const hadPendingProfile = pendingProfileTimerRef.current !== null;
    if (pendingProfileTimerRef.current) {
      clearTimeout(pendingProfileTimerRef.current);
      pendingProfileTimerRef.current = null;
    }

    setSyncStatus("saving");
    const taskPromise = writeQueueRef.current.then(async () => {
      if (hadPendingProfile) {
        await saveCloudProfile(profileRef.current);
      }
      return deleteCloudProfilePreset(id);
    });
    writeQueueRef.current = taskPromise.then(
      () => undefined,
      () => undefined
    );

    try {
      const updated = await taskPromise;
      if (activeUserIdRef.current === capturedUserId) {
        setPresets(updated);
        setSyncStatus("saved");
      }
      return updated;
    } catch (err) {
      if (activeUserIdRef.current === capturedUserId) {
        setSyncStatus("error");
      }
      throw err;
    }
  }

  async function handleAnalyze() {
    setError(null);
    setStorageError(null);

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
    const startedInCloud = isCloud;
    const startedUserId = userId;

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

      if (startedInCloud && activeUserIdRef.current === startedUserId) {
        const newItem: HistoryItem = {
          id: generateClientId(),
          createdAt: new Date().toISOString(),
          vacancyPreview: vacancyText.trim().replace(/\s+/g, " ").slice(0, 160),
          result: analysis,
          status: "draft",
          notes: "",
        };

        setHistory((prev) => [newItem, ...prev]);
        setActiveHistoryId(newItem.id);

        try {
          await upsertCloudHistoryItem(newItem);
        } catch (saveErr) {
          setStorageError(
            saveErr instanceof Error
              ? `Разбор готов, но не удалось сохранить в облако: ${saveErr.message}`
              : "Разбор готов, но не удалось сохранить в облако."
          );
        }
      } else {
        const updatedHistory = saveHistoryItem(vacancyText, analysis);
        setHistory(updatedHistory);
        setActiveHistoryId(updatedHistory[0]?.id ?? null);
      }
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

  function handleLetterUpdated(coverLetter: string, targetId?: string | null) {
    if (!targetId || targetId === activeHistoryId) {
      setResult((prev) => (prev ? { ...prev, coverLetter } : prev));
    }
    if (!targetId) return;

    setHistory((prev) =>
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

  async function handleDeleteHistory(id: string) {
    setStorageError(null);

    if (isCloud) {
      try {
        await deleteCloudHistoryItem(id);
        const updated = history.filter((item) => item.id !== id);
        setHistory(updated);
        if (activeHistoryId === id) {
          setActiveHistoryId(null);
          setResult(null);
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

    const updated = deleteHistoryItem(id);
    setHistory(updated);
    if (activeHistoryId === id) {
      setActiveHistoryId(null);
      setResult(null);
    }
  }

  async function handleClearHistory() {
    setStorageError(null);

    if (isCloud) {
      try {
        await clearCloudHistory();
        setHistory([]);
        setActiveHistoryId(null);
        setResult(null);
      } catch (err) {
        setStorageError(
          err instanceof Error
            ? `Не удалось очистить историю: ${err.message}`
            : "Не удалось очистить историю."
        );
      }
      return;
    }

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
        {isStorageLoading && (
          <p className="mt-2 text-xs text-zinc-400">
            Загрузка профиля и истории из облака...
          </p>
        )}
        {storageError && (
          <p className="mt-2 rounded-lg border border-rose-500/40 bg-rose-500/10 px-3 py-2 text-xs text-rose-300">
            {storageError}
          </p>
        )}
      </div>

      <main className="grid gap-6 lg:grid-cols-12">
        <div className="space-y-6 lg:col-span-5">
          <ProfileForm
            key={userId ?? "guest"}
            profile={profile}
            onChange={handleProfileChange}
            presets={presets}
            onSavePreset={handleSavePreset}
            onDeletePreset={handleDeletePreset}
            isCloud={isCloud}
            syncStatus={syncStatus}
          />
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
            onDelete={(id) => void handleDeleteHistory(id)}
            onClearAll={() => void handleClearHistory()}
          />
        </div>

        <div className="lg:col-span-7">
          {result ? (
            <ResultCard
              result={result}
              meta={result.meta}
              historyId={activeHistoryId ?? undefined}
              profile={profile}
              isCloud={isCloud}
              onLetterUpdated={handleLetterUpdated}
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