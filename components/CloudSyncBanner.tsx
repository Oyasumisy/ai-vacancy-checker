"use client";

import { useEffect, useState } from "react";
import { CloudUpload, Loader2, Trash2, X } from "lucide-react";
import { createClient } from "@/lib/supabase/client";
import { clearLocalUserData } from "@/lib/storage";
import {
  checkLocalDataToSync,
  migrateLocalDataToCloud,
  type LocalSyncPreview,
  type MigrationResult,
} from "@/lib/cloudStorage";

const isSupabaseConfigured = Boolean(
  process.env.NEXT_PUBLIC_SUPABASE_URL &&
    process.env.NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY
);

function getDismissKey(userId: string) {
  return `ai_vacancy_checker_sync_dismissed_${userId}`;
}

function isDismissed(userId: string): boolean {
  try {
    return window.sessionStorage.getItem(getDismissKey(userId)) === "1";
  } catch {
    return false;
  }
}

function markDismissed(userId: string) {
  try {
    window.sessionStorage.setItem(getDismissKey(userId), "1");
  } catch {
    // Игнорируем ограничения sessionStorage
  }
}

function formatPreviewParts(preview: LocalSyncPreview): string {
  const parts: string[] = [];
  if (preview.newVacancyCount > 0) {
    parts.push(`вакансий: ${preview.newVacancyCount}`);
  }
  if (preview.hasLocalProfileToUpload) {
    parts.push("профиль");
  }
  if (preview.newPresetCount > 0) {
    parts.push(`пресетов: ${preview.newPresetCount}`);
  }
  return parts.join(", ");
}

function formatResultParts(result: MigrationResult): string {
  const parts: string[] = [];
  if (result.migratedVacancies > 0) {
    parts.push(`вакансий: ${result.migratedVacancies}`);
  }
  if (result.migratedProfile) {
    parts.push("профиль");
  }
  if (result.migratedPresets > 0) {
    parts.push(`пресетов: ${result.migratedPresets}`);
  }
  if (parts.length === 0) {
    return "Все локальные записи уже были в облаке.";
  }
  const skippedNote =
    result.skippedVacancies > 0
      ? ` (пропущено дублей: ${result.skippedVacancies})`
      : "";
  return `Перенесено — ${parts.join(", ")}${skippedNote}.`;
}

export function CloudSyncBanner() {
  const [userId, setUserId] = useState<string | null>(null);
  const [preview, setPreview] = useState<LocalSyncPreview | null>(null);
  const [result, setResult] = useState<MigrationResult | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    if (!isSupabaseConfigured) return;

    let active = true;
    const supabase = createClient();

    async function inspectForUser(nextUserId: string | null) {
      if (!active) return;
      setUserId(nextUserId);
      setResult(null);
      setError(null);

      if (!nextUserId || isDismissed(nextUserId)) {
        setPreview(null);
        return;
      }

      try {
        const nextPreview = await checkLocalDataToSync();
        if (!active) return;
        setPreview(nextPreview?.hasAnythingToSync ? nextPreview : null);
      } catch {
        if (!active) return;
        setPreview(null);
      }
    }

    const {
      data: { subscription },
    } = supabase.auth.onAuthStateChange((_event, session) => {
      void inspectForUser(session?.user.id ?? null);
    });

    supabase.auth
      .getUser()
      .then(({ data }) => {
        void inspectForUser(data.user?.id ?? null);
      })
      .catch(() => {
        if (!active) return;
        setPreview(null);
      });

    return () => {
      active = false;
      subscription.unsubscribe();
    };
  }, []);

  async function handleMigrate() {
    setBusy(true);
    setError(null);

    try {
      const migration = await migrateLocalDataToCloud();
      setResult(migration);
      setPreview(null);
      window.dispatchEvent(new Event("ai-vacancy-checker:cloud-synced"));
    } catch (err) {
      setError(
        err instanceof Error
          ? err.message
          : "Не удалось перенести данные в облако."
      );
    } finally {
      setBusy(false);
    }
  }

  function handleDismiss() {
    if (userId) markDismissed(userId);
    setPreview(null);
    setResult(null);
    setError(null);
  }

  function handleClearLocal() {
    clearLocalUserData();
    if (userId) markDismissed(userId);
    setPreview(null);
    setResult(null);
    setError(null);
  }

  if (!userId || (!preview && !result && !error)) {
    return null;
  }

  return (
    <div className="border-b border-zinc-800/80 bg-zinc-950/90">
      <div className="mx-auto flex max-w-6xl flex-col gap-3 px-4 py-2.5 sm:flex-row sm:items-center sm:justify-between">
        {result ? (
          <>
            <p className="text-xs text-emerald-300">
              {formatResultParts(result)} Очистить локальную копию в этом
              браузере, чтобы она не смешалась с другим аккаунтом?
            </p>
            <div className="flex shrink-0 items-center gap-2">
              <button
                type="button"
                onClick={handleClearLocal}
                className="inline-flex h-8 items-center gap-1.5 rounded-lg border border-zinc-700 bg-zinc-900 px-3 text-xs font-medium text-zinc-200 transition hover:bg-zinc-800"
              >
                <Trash2 className="h-3.5 w-3.5" />
                <span>Очистить локально</span>
              </button>
              <button
                type="button"
                onClick={handleDismiss}
                className="inline-flex h-8 items-center rounded-lg px-2.5 text-xs text-zinc-400 transition hover:bg-zinc-900 hover:text-zinc-200"
              >
                Оставить
              </button>
            </div>
          </>
        ) : (
          <>
            <div className="flex flex-col gap-0.5 text-xs">
              <span className="text-zinc-200">
                Найдены локальные данные в этом браузере (
                {preview ? formatPreviewParts(preview) : "ожидают переноса"}).
              </span>
              {error && <span className="text-red-400">{error}</span>}
            </div>

            <div className="flex shrink-0 items-center gap-2">
              <button
                type="button"
                onClick={handleMigrate}
                disabled={busy}
                className="inline-flex h-8 items-center gap-1.5 rounded-lg bg-emerald-500 px-3 text-xs font-semibold text-zinc-950 transition hover:bg-emerald-400 disabled:opacity-50"
              >
                {busy ? (
                  <Loader2 className="h-3.5 w-3.5 animate-spin" />
                ) : (
                  <CloudUpload className="h-3.5 w-3.5" />
                )}
                <span>Перенести в облако</span>
              </button>
              <button
                type="button"
                onClick={handleDismiss}
                title="Позже"
                aria-label="Скрыть уведомление"
                className="inline-flex h-8 w-8 items-center justify-center rounded-lg border border-zinc-800 text-zinc-400 transition hover:bg-zinc-900 hover:text-zinc-100"
              >
                <X className="h-3.5 w-3.5" />
              </button>
            </div>
          </>
        )}
      </div>
    </div>
  );
}