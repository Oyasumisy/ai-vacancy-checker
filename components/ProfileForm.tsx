"use client";

import { useEffect, useRef, useState } from "react";
import {
  AlertCircle,
  BookmarkPlus,
  Check,
  ChevronDown,
  ChevronUp,
  FileText,
  FileUp,
  Loader2,
  Sparkles,
  Trash2,
  User,
  X,
} from "lucide-react";
import {
  PROFILE_PARSE_MAX_PDF_BYTES as MAX_PDF_BYTES,
  PROFILE_PARSE_MAX_TEXT_CHARS as MAX_TEXT_CHARS,
} from "@/lib/schema";
import {
  deleteProfilePreset,
  loadProfilePresets,
  saveProfilePreset,
} from "@/lib/storage";
import type {
  ProfileParseResponse,
  ProfilePreset,
  UserProfile,
} from "@/types/vacancy";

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

function readFileAsBase64(file: File): Promise<string> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => {
      const result = typeof reader.result === "string" ? reader.result : "";
      const clean = result.replace(/^data:[^,]*;base64,/, "");
      if (!clean) {
        reject(new Error("Не удалось прочитать содержимое PDF-файла."));
        return;
      }
      resolve(clean);
    };
    reader.onerror = () => reject(new Error("Ошибка чтения файла."));
    reader.readAsDataURL(file);
  });
}

function formatBytes(bytes: number): string {
  if (bytes < 1024) return `${bytes} Б`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(0)} КБ`;
  return `${(bytes / (1024 * 1024)).toFixed(2)} МБ`;
}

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

  // Состояние импорта резюме
  const [importOpen, setImportOpen] = useState(false);
  const [importTab, setImportTab] = useState<"pdf" | "text">("pdf");
  const [selectedPdf, setSelectedPdf] = useState<File | null>(null);
  const [resumeText, setResumeText] = useState("");
  const [parsing, setParsing] = useState(false);
  const [parseError, setParseError] = useState<string | null>(null);
  const [parsedPreview, setParsedPreview] =
    useState<ProfileParseResponse | null>(null);
  const [keepPreferences, setKeepPreferences] = useState(true);
  const fileInputRef = useRef<HTMLInputElement | null>(null);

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

  function handleSelectPdf(file: File | null) {
    setParseError(null);
    setParsedPreview(null);

    if (!file) {
      setSelectedPdf(null);
      return;
    }

    const looksLikePdf =
      file.type === "application/pdf" ||
      file.name.toLowerCase().endsWith(".pdf");
    if (!looksLikePdf) {
      setSelectedPdf(null);
      setParseError("Выбери файл в формате PDF (.pdf).");
      if (fileInputRef.current) fileInputRef.current.value = "";
      return;
    }

    if (file.size === 0) {
      setSelectedPdf(null);
      setParseError("Выбранный файл пустой.");
      if (fileInputRef.current) fileInputRef.current.value = "";
      return;
    }

    if (file.size > MAX_PDF_BYTES) {
      setSelectedPdf(null);
      setParseError(
        `Файл весит ${formatBytes(file.size)}. Лимит для разбора — 3 МБ.`
      );
      if (fileInputRef.current) fileInputRef.current.value = "";
      return;
    }

    setSelectedPdf(file);
  }

  async function handleParseResume() {
    setParseError(null);
    setParsedPreview(null);

    if (importTab === "pdf" && !selectedPdf) {
      setParseError("Сначала выбери PDF-файл резюме.");
      return;
    }

    if (importTab === "text") {
      const len = resumeText.trim().length;
      if (len < 30) {
        setParseError("Вставь хотя бы 30 символов текста резюме.");
        return;
      }
      if (len > MAX_TEXT_CHARS) {
        setParseError(`Текст длиннее ${MAX_TEXT_CHARS} символов — сократи его.`);
        return;
      }
    }

    setParsing(true);
    try {
      let payload: Record<string, string>;
      if (importTab === "pdf" && selectedPdf) {
        const dataBase64 = await readFileAsBase64(selectedPdf);
        payload = {
          mode: "pdf",
          fileName: selectedPdf.name.slice(0, 200),
          mimeType: "application/pdf",
          dataBase64,
        };
      } else {
        payload = {
          mode: "text",
          text: resumeText.trim(),
        };
      }

      const res = await fetch("/api/profile/parse", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(payload),
      });

      const raw = await res.text();
      let data: unknown = null;
      try {
        data = raw ? JSON.parse(raw) : null;
      } catch {
        data = null;
      }

      if (!res.ok) {
        const serverMessage =
          data &&
          typeof data === "object" &&
          "error" in data &&
          typeof (data as { error?: unknown }).error === "string"
            ? (data as { error: string }).error
            : res.status === 413
              ? "Файл слишком большой для сервера. Используй PDF до 3 МБ или вставь текст."
              : `Ошибка сервера (${res.status}). Попробуй ещё раз.`;
        setParseError(serverMessage);
        return;
      }

      const parsed = data as Partial<ProfileParseResponse> | null;
      if (!parsed || typeof parsed !== "object" || !parsed.profile) {
        setParseError("Сервер вернул неожиданный формат ответа.");
        return;
      }

      const normalized: ProfileParseResponse = {
        profile: {
          fullName:
            typeof parsed.profile.fullName === "string"
              ? parsed.profile.fullName
              : "",
          skills:
            typeof parsed.profile.skills === "string"
              ? parsed.profile.skills
              : "",
          experience:
            typeof parsed.profile.experience === "string"
              ? parsed.profile.experience
              : "",
          preferences:
            typeof parsed.profile.preferences === "string"
              ? parsed.profile.preferences
              : "",
        },
        suggestedPresetName:
          typeof parsed.suggestedPresetName === "string"
            ? parsed.suggestedPresetName
            : "",
        warnings: Array.isArray(parsed.warnings)
          ? parsed.warnings.filter(
              (item): item is string => typeof item === "string"
            )
          : [],
        meta: parsed.meta,
      };

      setParsedPreview(normalized);
      setKeepPreferences(profile.preferences.trim().length > 0);
    } catch (err) {
      setParseError(
        err instanceof Error
          ? err.message
          : "Не удалось отправить резюме на разбор."
      );
    } finally {
      setParsing(false);
    }
  }

  function handleApplyParsed() {
    if (!parsedPreview) return;

    const extracted = parsedPreview.profile;
    const nextProfile: UserProfile = {
      ...profile,
      fullName: extracted.fullName || profile.fullName || "",
      skills: extracted.skills || profile.skills,
      experience: extracted.experience || profile.experience,
      preferences:
        keepPreferences && profile.preferences.trim()
          ? profile.preferences
          : extracted.preferences || profile.preferences,
    };

    onChange(nextProfile);
    setActivePresetId(null);

    if (!presetName.trim() && parsedPreview.suggestedPresetName) {
      setPresetName(parsedPreview.suggestedPresetName);
    }

    setPresetError(false);
    setPresetMessage(
      parsedPreview.suggestedPresetName
        ? `Данные из резюме подставлены. При желании сохрани как пресет «${parsedPreview.suggestedPresetName}».`
        : "Данные из резюме подставлены в форму."
    );
    setParsedPreview(null);
    setImportOpen(false);
    setSelectedPdf(null);
    setResumeText("");
    if (fileInputRef.current) fileInputRef.current.value = "";
  }

  function handleCancelPreview() {
    setParsedPreview(null);
    setParseError(null);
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

      {/* Импорт из резюме (PDF / текст) */}
      <div className="mb-4 rounded-lg border border-zinc-800 bg-zinc-950/60">
        <button
          type="button"
          onClick={() => {
            setImportOpen((prev) => !prev);
            setParseError(null);
          }}
          className="flex w-full items-center justify-between gap-2 px-3 py-2.5 text-left text-xs font-medium text-zinc-200 transition hover:text-emerald-300"
        >
          <span className="inline-flex items-center gap-2">
            <Sparkles className="h-3.5 w-3.5 text-emerald-400" />
            Импортировать из резюме (PDF или текст)
          </span>
          {importOpen ? (
            <ChevronUp className="h-4 w-4 text-zinc-500" />
          ) : (
            <ChevronDown className="h-4 w-4 text-zinc-500" />
          )}
        </button>

        {importOpen && (
          <div className="space-y-3 border-t border-zinc-800 p-3">
            <div className="flex gap-1.5">
              <button
                type="button"
                onClick={() => {
                  setImportTab("pdf");
                  setParseError(null);
                  setParsedPreview(null);
                }}
                className={`inline-flex items-center gap-1.5 rounded-md border px-2.5 py-1 text-[11px] font-medium transition ${
                  importTab === "pdf"
                    ? "border-emerald-500/50 bg-emerald-500/15 text-emerald-300"
                    : "border-zinc-700 bg-zinc-900 text-zinc-400 hover:text-zinc-200"
                }`}
              >
                <FileUp className="h-3.5 w-3.5" />
                PDF-файл (до 3 МБ)
              </button>
              <button
                type="button"
                onClick={() => {
                  setImportTab("text");
                  setParseError(null);
                  setParsedPreview(null);
                }}
                className={`inline-flex items-center gap-1.5 rounded-md border px-2.5 py-1 text-[11px] font-medium transition ${
                  importTab === "text"
                    ? "border-emerald-500/50 bg-emerald-500/15 text-emerald-300"
                    : "border-zinc-700 bg-zinc-900 text-zinc-400 hover:text-zinc-200"
                }`}
              >
                <FileText className="h-3.5 w-3.5" />
                Вставить текст
              </button>
            </div>

            {importTab === "pdf" ? (
              <div className="space-y-2">
                <input
                  ref={fileInputRef}
                  type="file"
                  accept="application/pdf,.pdf"
                  onChange={(e) => handleSelectPdf(e.target.files?.[0] ?? null)}
                  className="block w-full cursor-pointer rounded-md border border-dashed border-zinc-700 bg-zinc-900 px-3 py-2 text-xs text-zinc-300 file:mr-3 file:cursor-pointer file:rounded file:border-0 file:bg-zinc-800 file:px-2.5 file:py-1 file:text-[11px] file:font-medium file:text-zinc-200 hover:border-emerald-500/50"
                />
                {selectedPdf && (
                  <p className="text-[11px] text-zinc-400">
                    Выбран:{" "}
                    <span className="text-zinc-200">{selectedPdf.name}</span>{" "}
                    ({formatBytes(selectedPdf.size)})
                  </p>
                )}
                <p className="text-[11px] text-zinc-500">
                  Подойдёт PDF-экспорт с Work.ua, Robota.ua, Djinni или LinkedIn.
                  Контакты и документы не сохраняются.
                </p>
              </div>
            ) : (
              <div className="space-y-1.5">
                <textarea
                  rows={4}
                  value={resumeText}
                  onChange={(e) => {
                    setResumeText(e.target.value);
                    if (parseError) setParseError(null);
                  }}
                  placeholder="Вставь скопированный текст своего резюме..."
                  className="w-full rounded-md border border-zinc-700 bg-zinc-900 px-2.5 py-2 text-xs text-zinc-100 placeholder-zinc-500 focus:border-emerald-500 focus:outline-none"
                />
                <div className="flex items-center justify-between text-[11px] text-zinc-500">
                  <span>Лимит: {MAX_TEXT_CHARS.toLocaleString("ru-RU")} символов</span>
                  <span>{resumeText.trim().length} симв.</span>
                </div>
              </div>
            )}

            <div className="flex items-center justify-between gap-2">
              <button
                type="button"
                disabled={parsing}
                onClick={() => void handleParseResume()}
                className="inline-flex items-center gap-1.5 rounded-md bg-emerald-600 px-3 py-1.5 text-xs font-medium text-white transition hover:bg-emerald-500 disabled:cursor-not-allowed disabled:opacity-50"
              >
                {parsing ? (
                  <>
                    <Loader2 className="h-3.5 w-3.5 animate-spin" />
                    Разбираю резюме...
                  </>
                ) : (
                  <>
                    <Sparkles className="h-3.5 w-3.5" />
                    Разобрать резюме
                  </>
                )}
              </button>
              {parsedPreview?.meta && (
                <span className="text-[10px] text-zinc-500">
                  {parsedPreview.meta.model} · {parsedPreview.meta.durationMs} мс
                </span>
              )}
            </div>

            {parseError && (
              <div className="flex items-start gap-2 rounded-md border border-rose-500/30 bg-rose-500/10 p-2.5 text-[11px] text-rose-200">
                <AlertCircle className="mt-0.5 h-3.5 w-3.5 shrink-0 text-rose-400" />
                <span>{parseError}</span>
              </div>
            )}

            {parsedPreview && (
              <div className="space-y-2.5 rounded-md border border-emerald-500/30 bg-emerald-500/5 p-3">
                <div className="flex items-center justify-between gap-2">
                  <span className="text-xs font-medium text-emerald-300">
                    Предпросмотр перед подстановкой
                  </span>
                  {parsedPreview.suggestedPresetName && (
                    <span className="rounded-full border border-emerald-500/30 bg-emerald-500/10 px-2 py-0.5 text-[10px] text-emerald-200">
                      Пресет: {parsedPreview.suggestedPresetName}
                    </span>
                  )}
                </div>

                <dl className="space-y-1.5 text-[11px]">
                  <div>
                    <dt className="text-zinc-500">Имя:</dt>
                    <dd className="text-zinc-200">
                      {parsedPreview.profile.fullName || (
                        <span className="text-zinc-500">
                          не найдено — сохранится текущее
                        </span>
                      )}
                    </dd>
                  </div>
                  <div>
                    <dt className="text-zinc-500">Навыки:</dt>
                    <dd className="text-zinc-200">
                      {parsedPreview.profile.skills || (
                        <span className="text-zinc-500">
                          не найдено — сохранится текущее
                        </span>
                      )}
                    </dd>
                  </div>
                  <div>
                    <dt className="text-zinc-500">Опыт:</dt>
                    <dd className="text-zinc-200">
                      {parsedPreview.profile.experience || (
                        <span className="text-zinc-500">
                          не найдено — сохранится текущее
                        </span>
                      )}
                    </dd>
                  </div>
                  <div>
                    <dt className="text-zinc-500">Фильтры / пожелания:</dt>
                    <dd className="text-zinc-200">
                      {parsedPreview.profile.preferences || (
                        <span className="text-zinc-500">
                          не указаны — сохранятся текущие
                        </span>
                      )}
                    </dd>
                  </div>
                </dl>

                {profile.preferences.trim().length > 0 &&
                  parsedPreview.profile.preferences && (
                    <label className="flex cursor-pointer items-center gap-2 text-[11px] text-zinc-300">
                      <input
                        type="checkbox"
                        checked={keepPreferences}
                        onChange={(e) => setKeepPreferences(e.target.checked)}
                        className="h-3.5 w-3.5 rounded border-zinc-600 bg-zinc-900 accent-emerald-500"
                      />
                      Сохранить мои текущие фильтры и красные флаги
                    </label>
                  )}

                {parsedPreview.warnings.length > 0 && (
                  <ul className="space-y-1 rounded-md border border-amber-500/25 bg-amber-500/10 px-2.5 py-2 text-[11px] text-amber-200">
                    {parsedPreview.warnings.map((warning, idx) => (
                      <li key={idx}>• {warning}</li>
                    ))}
                  </ul>
                )}

                <div className="flex flex-wrap gap-2 pt-1">
                  <button
                    type="button"
                    onClick={handleApplyParsed}
                    className="inline-flex items-center gap-1 rounded-md bg-emerald-600 px-3 py-1.5 text-xs font-medium text-white transition hover:bg-emerald-500"
                  >
                    <Check className="h-3.5 w-3.5" />
                    Применить в форму
                  </button>
                  <button
                    type="button"
                    onClick={handleCancelPreview}
                    className="inline-flex items-center gap-1 rounded-md border border-zinc-700 bg-zinc-900 px-3 py-1.5 text-xs font-medium text-zinc-300 transition hover:border-zinc-500"
                  >
                    <X className="h-3.5 w-3.5" />
                    Отменить
                  </button>
                </div>
              </div>
            )}
          </div>
        )}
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