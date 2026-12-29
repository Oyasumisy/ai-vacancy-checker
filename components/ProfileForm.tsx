"use client";

import { useEffect, useState } from "react";
import { BookmarkPlus, Trash2, User } from "lucide-react";
import {
  deleteProfilePreset,
  loadProfilePresets,
  saveProfilePreset,
} from "@/lib/storage";
import type { ProfilePreset, UserProfile } from "@/types/vacancy";

interface ProfileFormProps {
  profile: UserProfile;
  onChange: (updated: UserProfile) => void;
  presets?: ProfilePreset[];
  onSavePreset?: (
    name: string,
    profile: UserProfile,
    existingId?: string
  ) => Promise<ProfilePreset[]> | ProfilePreset[];
  onDeletePreset?: (id: string) => Promise<ProfilePreset[]> | ProfilePreset[];
  isCloud?: boolean;
  syncStatus?: "idle" | "saving" | "saved" | "error";
}

const QUICK_TEMPLATES: Array<{
  label: string;
  skills: string;
  experience: string;
  preferences: string;
}> = [
  {
    label: "QA",
    skills:
      "Manual QA, тест-кейсы, баг-репорты, Chrome DevTools, Postman, SQL, HTML/CSS",
    experience: "студент 4 курса КН, учебные проекты и тестирование веб-приложений",
    preferences: "удалёнка, гибкий график, менторство",
  },
  {
    label: "Frontend",
    skills:
      "HTML, CSS, Tailwind CSS, JavaScript, TypeScript, React, Next.js, Git",
    experience: "студент 4 курса КН, собственные учебные веб-проекты",
    preferences: "удалёнка, адекватный онбординг, без переработок",
  },
  {
    label: "Support",
    skills:
      "техподдержка пользователей, диагностика ошибок, SQL (базово), тикет-системы, документация, английский B1+",
    experience: "студент 4 курса КН, уверенная работа с ПО и базами данных",
    preferences: "удалёнка, понятный график смен, обучение продукту",
  },
];

export function ProfileForm({
  profile,
  onChange,
  presets: controlledPresets,
  onSavePreset,
  onDeletePreset,
  isCloud = false,
  syncStatus = "idle",
}: ProfileFormProps) {
  const [localPresets, setLocalPresets] = useState<ProfilePreset[]>([]);
  const [activePresetId, setActivePresetId] = useState<string | null>(null);
  const [presetName, setPresetName] = useState("");
  const [presetMessage, setPresetMessage] = useState<string | null>(null);
  const [presetError, setPresetError] = useState(false);
  const [presetBusy, setPresetBusy] = useState(false);

  const isControlled = controlledPresets !== undefined;
  const presets = isControlled ? controlledPresets : localPresets;

  useEffect(() => {
    if (isControlled) return;
    setLocalPresets(loadProfilePresets());
  }, [isControlled]);

  function handleFieldChange(field: keyof UserProfile, value: string) {
    onChange({ ...profile, [field]: value });
    if (presetMessage) {
      setPresetMessage(null);
      setPresetError(false);
    }
  }

  function handleApplyTemplate(template: (typeof QUICK_TEMPLATES)[number]) {
    onChange({
      fullName: profile.fullName ?? "",
      skills: template.skills,
      experience: template.experience,
      preferences: template.preferences,
    });
    setActivePresetId(null);
    setPresetName(template.label);
    setPresetError(false);
    setPresetMessage(`Подставлен шаблон «${template.label}».`);
  }

  function handleApplyPreset(preset: ProfilePreset) {
    onChange({
      fullName: preset.profile.fullName ?? "",
      skills: preset.profile.skills,
      experience: preset.profile.experience,
      preferences: preset.profile.preferences,
    });
    setActivePresetId(preset.id);
    setPresetName(preset.name);
    setPresetError(false);
    setPresetMessage(`Применён пресет «${preset.name}».`);
  }

  async function handleSavePreset() {
    const cleanName = presetName.trim();
    if (!cleanName) {
      setPresetError(true);
      setPresetMessage("Укажи название пресета (например, Manual QA).");
      return;
    }
    if (profile.skills.trim().length < 2) {
      setPresetError(true);
      setPresetMessage("Сначала заполни хотя бы пару навыков.");
      return;
    }

    const existing = presets.find(
      (preset) => preset.name.toLowerCase() === cleanName.toLowerCase()
    );

    setPresetBusy(true);
    setPresetError(false);

    try {
      const updated = onSavePreset
        ? await onSavePreset(cleanName, profile, existing?.id)
        : saveProfilePreset(cleanName, profile, existing?.id);

      if (!isControlled) {
        setLocalPresets(updated);
      }

      const saved = updated.find(
        (preset) => preset.name.toLowerCase() === cleanName.toLowerCase()
      );
      setActivePresetId(saved?.id ?? null);
      setPresetMessage(
        existing
          ? `Пресет «${cleanName}» обновлён.`
          : `Пресет «${cleanName}» сохранён.`
      );
    } catch (err) {
      setPresetError(true);
      setPresetMessage(
        err instanceof Error ? err.message : "Не удалось сохранить пресет."
      );
    } finally {
      setPresetBusy(false);
    }
  }

  async function handleDeletePreset(id: string) {
    const target = presets.find((preset) => preset.id === id);
    setPresetBusy(true);
    setPresetError(false);

    try {
      const updated = onDeletePreset
        ? await onDeletePreset(id)
        : deleteProfilePreset(id);

      if (!isControlled) {
        setLocalPresets(updated);
      }

      if (activePresetId === id) {
        setActivePresetId(null);
      }
      if (target) {
        setPresetMessage(`Пресет «${target.name}» удалён.`);
      }
    } catch (err) {
      setPresetError(true);
      setPresetMessage(
        err instanceof Error ? err.message : "Не удалось удалить пресет."
      );
    } finally {
      setPresetBusy(false);
    }
  }

  return (
    <section className="rounded-xl border border-zinc-800 bg-zinc-900/60 p-5">
      <div className="mb-4 flex flex-wrap items-center justify-between gap-2">
        <div className="flex items-center gap-2">
          <User className="h-5 w-5 text-emerald-400" />
          <h2 className="text-base font-semibold text-zinc-100">Твой профиль</h2>
          {isCloud ? (
            <span
              className={`rounded-full border px-2 py-0.5 text-[10px] font-medium ${
                syncStatus === "error"
                  ? "border-rose-500/40 bg-rose-500/10 text-rose-300"
                  : syncStatus === "saving"
                    ? "border-amber-500/40 bg-amber-500/10 text-amber-300"
                    : "border-emerald-500/40 bg-emerald-500/10 text-emerald-300"
              }`}
            >
              {syncStatus === "saving"
                ? "Сохранение..."
                : syncStatus === "saved"
                  ? "Сохранено в облаке"
                  : syncStatus === "error"
                    ? "Ошибка синхр."
                    : "Облако"}
            </span>
          ) : (
            <span className="rounded-full border border-zinc-700 bg-zinc-950 px-2 py-0.5 text-[10px] font-medium text-zinc-400">
              Локально
            </span>
          )}
        </div>

        <div className="flex flex-wrap items-center gap-1.5">
          <span className="text-[11px] text-zinc-500">Шаблоны:</span>
          {QUICK_TEMPLATES.map((tpl) => (
            <button
              key={tpl.label}
              type="button"
              onClick={() => handleApplyTemplate(tpl)}
              className="rounded-md border border-zinc-700 bg-zinc-950 px-2 py-0.5 text-[11px] font-medium text-zinc-300 transition hover:border-emerald-500/50 hover:text-emerald-300"
            >
              {tpl.label}
            </button>
          ))}
        </div>
      </div>

      {/* Сохранённые пресеты */}
      <div className="mb-4 space-y-2 rounded-lg border border-zinc-800 bg-zinc-950/60 p-3">
        {presets.length > 0 && (
          <div className="flex flex-wrap gap-1.5">
            {presets.map((preset) => {
              const isActive = activePresetId === preset.id;
              return (
                <div
                  key={preset.id}
                  className={`inline-flex items-center gap-1 rounded-full border px-2 py-0.5 text-[11px] transition ${
                    isActive
                      ? "border-emerald-500/50 bg-emerald-500/15 text-emerald-300"
                      : "border-zinc-700 bg-zinc-900 text-zinc-300 hover:border-zinc-500"
                  }`}
                >
                  <button
                    type="button"
                    onClick={() => handleApplyPreset(preset)}
                    className="font-medium"
                  >
                    {preset.name}
                  </button>
                  <button
                    type="button"
                    disabled={presetBusy}
                    onClick={() => void handleDeletePreset(preset.id)}
                    aria-label={`Удалить пресет ${preset.name}`}
                    className="rounded-full p-0.5 text-zinc-500 transition hover:text-rose-300 disabled:opacity-40"
                  >
                    <Trash2 className="h-3 w-3" />
                  </button>
                </div>
              );
            })}
          </div>
        )}

        <div className="flex gap-2">
          <input
            type="text"
            value={presetName}
            onChange={(e) => setPresetName(e.target.value)}
            onKeyDown={(e) => {
              if (e.key === "Enter") {
                e.preventDefault();
                void handleSavePreset();
              }
            }}
            placeholder="Название пресета (напр. Manual QA)"
            className="flex-1 rounded-md border border-zinc-700 bg-zinc-900 px-2.5 py-1.5 text-xs text-zinc-100 placeholder-zinc-500 focus:border-emerald-500 focus:outline-none"
          />
          <button
            type="button"
            disabled={presetBusy}
            onClick={() => void handleSavePreset()}
            className="inline-flex shrink-0 items-center gap-1 rounded-md border border-zinc-700 bg-zinc-900 px-2.5 py-1.5 text-xs font-medium text-zinc-200 transition hover:border-emerald-500/50 hover:text-emerald-300 disabled:opacity-50"
          >
            <BookmarkPlus className="h-3.5 w-3.5" />
            Сохранить
          </button>
        </div>

        {presetMessage && (
          <p
            className={`text-[11px] ${
              presetError ? "text-rose-300" : "text-emerald-300"
            }`}
          >
            {presetMessage}
          </p>
        )}
      </div>

      <div className="space-y-4">
        <div>
          <label
            htmlFor="fullName"
            className="mb-1.5 block text-sm font-medium text-zinc-300"
          >
            Имя для подписи в письме
          </label>
          <input
            id="fullName"
            type="text"
            value={profile.fullName ?? ""}
            onChange={(e) => handleFieldChange("fullName", e.target.value)}
            placeholder="Например: Артем"
            className="w-full rounded-lg border border-zinc-700 bg-zinc-950 px-3 py-2 text-sm text-zinc-100 placeholder-zinc-500 focus:border-emerald-500 focus:outline-none focus:ring-1 focus:ring-emerald-500"
          />
        </div>

        <div>
          <label
            htmlFor="skills"
            className="mb-1.5 block text-sm font-medium text-zinc-300"
          >
            Навыки и стек <span className="text-rose-400">*</span>
          </label>
          <textarea
            id="skills"
            rows={2}
            value={profile.skills}
            onChange={(e) => handleFieldChange("skills", e.target.value)}
            placeholder="Например: HTML, CSS, JS, Python, SQL, Manual QA, Selenium"
            className="w-full rounded-lg border border-zinc-700 bg-zinc-950 px-3 py-2 text-sm text-zinc-100 placeholder-zinc-500 focus:border-emerald-500 focus:outline-none focus:ring-1 focus:ring-emerald-500"
          />
        </div>

        <div>
          <label
            htmlFor="experience"
            className="mb-1.5 block text-sm font-medium text-zinc-300"
          >
            Опыт и уровень
          </label>
          <input
            id="experience"
            type="text"
            value={profile.experience}
            onChange={(e) => handleFieldChange("experience", e.target.value)}
            placeholder="Например: студент 4 курса КН, учебные проекты и лабораторные"
            className="w-full rounded-lg border border-zinc-700 bg-zinc-950 px-3 py-2 text-sm text-zinc-100 placeholder-zinc-500 focus:border-emerald-500 focus:outline-none focus:ring-1 focus:ring-emerald-500"
          />
        </div>

        <div>
          <label
            htmlFor="preferences"
            className="mb-1.5 block text-sm font-medium text-zinc-300"
          >
            Фильтры и красные флаги
          </label>
          <input
            id="preferences"
            type="text"
            value={profile.preferences}
            onChange={(e) => handleFieldChange("preferences", e.target.value)}
            placeholder="Например: только удалёнка, минимум созвонов, без офиса"
            className="w-full rounded-lg border border-zinc-700 bg-zinc-950 px-3 py-2 text-sm text-zinc-100 placeholder-zinc-500 focus:border-emerald-500 focus:outline-none focus:ring-1 focus:ring-emerald-500"
          />
        </div>
      </div>
    </section>
  );
}