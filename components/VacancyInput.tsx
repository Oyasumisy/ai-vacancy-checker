"use client";

import { FileText, Loader2, Sparkles } from "lucide-react";
import { VACANCY_PRESETS } from "@/lib/presets";
import type {
  LetterFormat,
  LetterLanguage,
  LetterSettings,
} from "@/types/vacancy";

interface VacancyInputProps {
  value: string;
  onChange: (value: string) => void;
  letterSettings: LetterSettings;
  onLetterSettingsChange: (settings: LetterSettings) => void;
  onAnalyze: () => void;
  isLoading: boolean;
  error: string | null;
}

const LANGUAGE_OPTIONS: { value: LetterLanguage; label: string }[] = [
  { value: "auto", label: "Авто (язык вакансии)" },
  { value: "ru", label: "Русский" },
  { value: "uk", label: "Украинский" },
  { value: "en", label: "Английский" },
];

const FORMAT_OPTIONS: { value: LetterFormat; label: string }[] = [
  { value: "short", label: "Короткое (TG / LinkedIn)" },
  { value: "full", label: "Полное письмо" },
];

export function VacancyInput({
  value,
  onChange,
  letterSettings,
  onLetterSettingsChange,
  onAnalyze,
  isLoading,
  error,
}: VacancyInputProps) {
  return (
    <section className="rounded-xl border border-zinc-800 bg-zinc-900/60 p-5">
      <div className="mb-3 flex items-center justify-between gap-2">
        <div className="flex items-center gap-2">
          <FileText className="h-5 w-5 text-emerald-400" />
          <h2 className="text-base font-semibold text-zinc-100">
            Текст вакансии
          </h2>
        </div>
        <span className="text-xs text-zinc-500">{value.length} симв.</span>
      </div>

      <div className="mb-3 flex flex-wrap gap-2">
        {VACANCY_PRESETS.map((preset) => (
          <button
            key={preset.id}
            type="button"
            onClick={() => onChange(preset.text)}
            className="rounded-md border border-zinc-700 bg-zinc-950 px-2.5 py-1 text-xs text-zinc-300 transition hover:border-emerald-500/60 hover:text-emerald-300"
          >
            Пример: {preset.label}
          </button>
        ))}
      </div>

      <textarea
        rows={8}
        value={value}
        onChange={(e) => onChange(e.target.value)}
        placeholder="Вставь сюда описание вакансии целиком (требования, обязанности, условия)..."
        className="w-full rounded-lg border border-zinc-700 bg-zinc-950 px-3 py-2.5 text-sm text-zinc-100 placeholder-zinc-500 focus:border-emerald-500 focus:outline-none focus:ring-1 focus:ring-emerald-500"
      />

      <div className="mt-3 grid gap-3 sm:grid-cols-2">
        <div>
          <label
            htmlFor="letter-lang"
            className="mb-1 block text-xs font-medium text-zinc-400"
          >
            Язык письма
          </label>
          <select
            id="letter-lang"
            value={letterSettings.language}
            onChange={(e) =>
              onLetterSettingsChange({
                ...letterSettings,
                language: e.target.value as LetterLanguage,
              })
            }
            className="w-full rounded-lg border border-zinc-700 bg-zinc-950 px-2.5 py-2 text-xs text-zinc-100 focus:border-emerald-500 focus:outline-none focus:ring-1 focus:ring-emerald-500"
          >
            {LANGUAGE_OPTIONS.map((opt) => (
              <option key={opt.value} value={opt.value}>
                {opt.label}
              </option>
            ))}
          </select>
        </div>

        <div>
          <label
            htmlFor="letter-format"
            className="mb-1 block text-xs font-medium text-zinc-400"
          >
            Формат письма
          </label>
          <select
            id="letter-format"
            value={letterSettings.format}
            onChange={(e) =>
              onLetterSettingsChange({
                ...letterSettings,
                format: e.target.value as LetterFormat,
              })
            }
            className="w-full rounded-lg border border-zinc-700 bg-zinc-950 px-2.5 py-2 text-xs text-zinc-100 focus:border-emerald-500 focus:outline-none focus:ring-1 focus:ring-emerald-500"
          >
            {FORMAT_OPTIONS.map((opt) => (
              <option key={opt.value} value={opt.value}>
                {opt.label}
              </option>
            ))}
          </select>
        </div>
      </div>

      {error && (
        <div className="mt-3 rounded-lg border border-rose-500/40 bg-rose-500/10 px-3 py-2 text-sm text-rose-300">
          {error}
        </div>
      )}

      <button
        type="button"
        onClick={onAnalyze}
        disabled={isLoading}
        className="mt-4 flex w-full items-center justify-center gap-2 rounded-lg bg-emerald-500 px-4 py-2.5 text-sm font-semibold text-zinc-950 transition hover:bg-emerald-400 disabled:cursor-not-allowed disabled:opacity-60"
      >
        {isLoading ? (
          <>
            <Loader2 className="h-4 w-4 animate-spin" />
            Анализирую вакансию...
          </>
        ) : (
          <>
            <Sparkles className="h-4 w-4" />
            Проверить вакансию
          </>
        )}
      </button>
    </section>
  );
}