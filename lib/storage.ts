import type {
  AnalysisResult,
  ApplicationStatus,
  HistoryItem,
  InterviewSummary,
  ProfilePreset,
  TelemetryEndpoint,
  TelemetryEvent,
  UserProfile,
} from "@/types/vacancy";

const PROFILE_KEY = "ai_vacancy_checker_profile_v1";
const PRESETS_KEY = "ai_vacancy_checker_presets_v1";
const HISTORY_KEY = "ai_vacancy_checker_history_v1";
const TELEMETRY_KEY = "ai_vacancy_checker_telemetry_v1";

const MAX_HISTORY_ITEMS = 25;
const MAX_PROFILE_PRESETS = 10;
const MAX_TELEMETRY_EVENTS = 200;

const VALID_STATUSES: ApplicationStatus[] = [
  "draft",
  "applied",
  "screening",
  "interview",
  "offer",
  "rejected",
];

const VALID_ENDPOINTS: TelemetryEndpoint[] = ["analyze", "interview", "letter"];

function isBrowser(): boolean {
  return (
    typeof window !== "undefined" && typeof window.localStorage !== "undefined"
  );
}

function generateId(): string {
  return typeof crypto !== "undefined" && typeof crypto.randomUUID === "function"
    ? crypto.randomUUID()
    : `${Date.now()}-${Math.random().toString(36).slice(2, 8)}`;
}

export function normalizeStatus(value: unknown): ApplicationStatus {
  if (
    typeof value === "string" &&
    VALID_STATUSES.includes(value as ApplicationStatus)
  ) {
    return value as ApplicationStatus;
  }
  return "draft";
}

export function normalizeProfile(value: unknown): UserProfile {
  const obj =
    value && typeof value === "object"
      ? (value as Record<string, unknown>)
      : {};
  return {
    fullName: typeof obj.fullName === "string" ? obj.fullName : "",
    skills: typeof obj.skills === "string" ? obj.skills : "",
    experience: typeof obj.experience === "string" ? obj.experience : "",
    preferences: typeof obj.preferences === "string" ? obj.preferences : "",
  };
}

export function normalizeLastInterview(
  value: unknown
): InterviewSummary | undefined {
  if (!value || typeof value !== "object") return undefined;
  const obj = value as Record<string, unknown>;
  const avg = Number(obj.averageScore);
  const count = Number(obj.answersCount);

  if (!Number.isFinite(avg) || !Number.isFinite(count) || count < 0) {
    return undefined;
  }

  const checklist = Array.isArray(obj.checklist)
    ? obj.checklist.map((entry) => String(entry).trim()).filter(Boolean)
    : undefined;

  return {
    averageScore: Math.max(0, Math.min(100, Math.round(avg))),
    answersCount: Math.round(count),
    finishedAt:
      typeof obj.finishedAt === "string"
        ? obj.finishedAt
        : new Date().toISOString(),
    ...(checklist ? { checklist } : {}),
  };
}

export function loadProfile(): UserProfile | null {
  if (!isBrowser()) return null;

  try {
    const raw = window.localStorage.getItem(PROFILE_KEY);
    if (!raw) return null;

    const parsed = JSON.parse(raw) as unknown;
    if (!parsed || typeof parsed !== "object") return null;

    return normalizeProfile(parsed);
  } catch {
    return null;
  }
}

export function saveProfile(profile: UserProfile): void {
  if (!isBrowser()) return;

  try {
    window.localStorage.setItem(
      PROFILE_KEY,
      JSON.stringify(normalizeProfile(profile))
    );
  } catch {
    // Игнорируем ошибки квоты/приватного режима
  }
}

export function loadProfilePresets(): ProfilePreset[] {
  if (!isBrowser()) return [];

  try {
    const raw = window.localStorage.getItem(PRESETS_KEY);
    if (!raw) return [];

    const parsed = JSON.parse(raw);
    if (!Array.isArray(parsed)) return [];

    return parsed
      .filter(
        (item): item is Record<string, unknown> =>
          Boolean(item) &&
          typeof item === "object" &&
          typeof item.id === "string" &&
          typeof item.name === "string"
      )
      .map((item) => ({
        id: item.id as string,
        name: (item.name as string).trim() || "Профиль",
        profile: normalizeProfile(item.profile),
        updatedAt:
          typeof item.updatedAt === "string"
            ? item.updatedAt
            : new Date().toISOString(),
      }));
  } catch {
    return [];
  }
}

function writeProfilePresets(presets: ProfilePreset[]): void {
  if (!isBrowser()) return;

  try {
    window.localStorage.setItem(
      PRESETS_KEY,
      JSON.stringify(presets.slice(0, MAX_PROFILE_PRESETS))
    );
  } catch {
    // Игнорируем ошибки квоты/приватного режима
  }
}

export function saveProfilePreset(
  name: string,
  profile: UserProfile,
  existingId?: string
): ProfilePreset[] {
  const cleanName = name.trim() || "Профиль";
  const normalized = normalizeProfile(profile);
  const current = loadProfilePresets();
  const now = new Date().toISOString();

  let updated: ProfilePreset[];
  if (existingId && current.some((preset) => preset.id === existingId)) {
    updated = current.map((preset) =>
      preset.id === existingId
        ? { ...preset, name: cleanName, profile: normalized, updatedAt: now }
        : preset
    );
  } else {
    const created: ProfilePreset = {
      id: generateId(),
      name: cleanName,
      profile: normalized,
      updatedAt: now,
    };
    updated = [created, ...current].slice(0, MAX_PROFILE_PRESETS);
  }

  writeProfilePresets(updated);
  return updated;
}

export function deleteProfilePreset(id: string): ProfilePreset[] {
  const updated = loadProfilePresets().filter((preset) => preset.id !== id);
  writeProfilePresets(updated);
  return updated;
}

export function loadHistory(): HistoryItem[] {
  if (!isBrowser()) return [];

  try {
    const raw = window.localStorage.getItem(HISTORY_KEY);
    if (!raw) return [];

    const parsed = JSON.parse(raw);
    if (!Array.isArray(parsed)) return [];

    return parsed
      .filter(
        (item): item is Record<string, unknown> =>
          Boolean(item) &&
          typeof item === "object" &&
          typeof item.id === "string" &&
          Boolean(item.result) &&
          typeof item.result === "object"
      )
      .map((item) => ({
        id: item.id as string,
        createdAt:
          typeof item.createdAt === "string"
            ? item.createdAt
            : new Date().toISOString(),
        vacancyPreview:
          typeof item.vacancyPreview === "string" ? item.vacancyPreview : "",
        result: item.result as AnalysisResult,
        status: normalizeStatus(item.status),
        notes: typeof item.notes === "string" ? item.notes : "",
        lastInterview: normalizeLastInterview(item.lastInterview),
      }));
  } catch {
    return [];
  }
}

function writeHistory(items: HistoryItem[]): void {
  if (!isBrowser()) return;

  try {
    window.localStorage.setItem(
      HISTORY_KEY,
      JSON.stringify(items.slice(0, MAX_HISTORY_ITEMS))
    );
  } catch {
    // Игнорируем ошибки квоты/приватного режима
  }
}

export function saveHistoryItem(
  vacancyText: string,
  result: AnalysisResult
): HistoryItem[] {
  const current = loadHistory();
  const normalizedPreview = vacancyText.trim().replace(/\s+/g, " ").slice(0, 160);

  const newItem: HistoryItem = {
    id: generateId(),
    createdAt: new Date().toISOString(),
    vacancyPreview: normalizedPreview,
    result,
    status: "draft",
    notes: "",
  };

  const updated = [newItem, ...current].slice(0, MAX_HISTORY_ITEMS);
  writeHistory(updated);
  return updated;
}

export function updateHistoryItemMeta(
  id: string,
  patch: {
    status?: ApplicationStatus;
    notes?: string;
    lastInterview?: InterviewSummary;
  }
): HistoryItem[] {
  const current = loadHistory();
  const updated = current.map((item) =>
    item.id === id
      ? {
          ...item,
          status: patch.status
            ? normalizeStatus(patch.status)
            : normalizeStatus(item.status),
          notes: patch.notes !== undefined ? patch.notes : (item.notes ?? ""),
          lastInterview:
            patch.lastInterview !== undefined
              ? normalizeLastInterview(patch.lastInterview)
              : normalizeLastInterview(item.lastInterview),
        }
      : item
  );

  writeHistory(updated);
  return updated;
}

export function deleteHistoryItem(id: string): HistoryItem[] {
  const current = loadHistory();
  const updated = current.filter((item) => item.id !== id);
  writeHistory(updated);
  return updated;
}

export function clearHistory(): void {
  if (!isBrowser()) return;

  try {
    window.localStorage.removeItem(HISTORY_KEY);
  } catch {
    // Игнорируем ошибки доступа
  }
}

export function exportHistoryAsJson(): string {
  const history = loadHistory();
  return JSON.stringify(
    {
      version: 1,
      exportedAt: new Date().toISOString(),
      items: history,
    },
    null,
    2
  );
}

export function importHistoryFromJson(raw: string): {
  imported: number;
  total: number;
} {
  const parsed = JSON.parse(raw) as unknown;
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

  const current = loadHistory();
  const byId = new Map(current.map((item) => [item.id, item]));
  let imported = 0;

  for (const entry of incoming) {
    if (
      entry &&
      typeof entry === "object" &&
      "id" in entry &&
      typeof (entry as { id: unknown }).id === "string" &&
      "result" in entry
    ) {
      const id = (entry as { id: string }).id;
      if (!byId.has(id)) {
        imported++;
      }
      byId.set(id, entry as (typeof current)[number]);
    }
  }

  const merged = Array.from(byId.values());
  writeHistory(merged);

  return { imported, total: merged.length };
}

export function loadTelemetry(): TelemetryEvent[] {
  if (!isBrowser()) return [];

  try {
    const raw = window.localStorage.getItem(TELEMETRY_KEY);
    if (!raw) return [];

    const parsed = JSON.parse(raw);
    if (!Array.isArray(parsed)) return [];

    return parsed
      .filter(
        (item): item is Record<string, unknown> =>
          Boolean(item) &&
          typeof item === "object" &&
          typeof item.id === "string" &&
          typeof item.model === "string" &&
          typeof item.ok === "boolean" &&
          VALID_ENDPOINTS.includes(item.endpoint as TelemetryEndpoint)
      )
      .map((item) => {
        const duration = Number(item.durationMs);
        const attempts = Number(item.attempts);
        return {
          id: item.id as string,
          timestamp:
            typeof item.timestamp === "string"
              ? item.timestamp
              : new Date().toISOString(),
          endpoint: item.endpoint as TelemetryEndpoint,
          model: item.model as string,
          durationMs:
            Number.isFinite(duration) && duration >= 0
              ? Math.round(duration)
              : 0,
          ok: item.ok as boolean,
          ...(Number.isFinite(attempts) && attempts > 0
            ? { attempts: Math.round(attempts) }
            : {}),
          ...(typeof item.fallbackUsed === "boolean"
            ? { fallbackUsed: item.fallbackUsed }
            : {}),
          ...(typeof item.errorCode === "string" && item.errorCode.trim()
            ? { errorCode: item.errorCode.trim() }
            : {}),
        };
      });
  } catch {
    return [];
  }
}

export function recordTelemetry(
  event: Omit<TelemetryEvent, "id" | "timestamp">
): TelemetryEvent[] {
  const current = loadTelemetry();
  const entry: TelemetryEvent = {
    ...event,
    id: generateId(),
    timestamp: new Date().toISOString(),
    durationMs: Math.max(0, Math.round(event.durationMs)),
  };

  const updated = [entry, ...current].slice(0, MAX_TELEMETRY_EVENTS);
  if (isBrowser()) {
    try {
      window.localStorage.setItem(TELEMETRY_KEY, JSON.stringify(updated));
    } catch {
      // Игнорируем ошибки квоты/приватного режима
    }
  }
  return updated;
}

export function clearTelemetry(): void {
  if (!isBrowser()) return;

  try {
    window.localStorage.removeItem(TELEMETRY_KEY);
  } catch {
    // Игнорируем ошибки доступа
  }
}

function escapeCsvCell(value: string | number | boolean | undefined): string {
  const raw = value === undefined ? "" : String(value);
  const neutralized = /^[=+\-@\t\r]/.test(raw) ? `'${raw}` : raw;
  return `"${neutralized.replace(/"/g, '""')}"`;
}

export function exportTelemetryAsCsv(): string {
  const events = loadTelemetry();
  const header = [
    "timestamp",
    "endpoint",
    "model",
    "duration_ms",
    "ok",
    "attempts",
    "fallback_used",
    "error_code",
  ].join(",");

  const rows = events.map((ev) =>
    [
      escapeCsvCell(ev.timestamp),
      escapeCsvCell(ev.endpoint),
      escapeCsvCell(ev.model),
      escapeCsvCell(ev.durationMs),
      escapeCsvCell(ev.ok),
      escapeCsvCell(ev.attempts),
      escapeCsvCell(ev.fallbackUsed),
      escapeCsvCell(ev.errorCode),
    ].join(",")
  );

  return [header, ...rows].join("\n");
}

export function updateHistoryCoverLetter(
  id: string,
  coverLetter: string
): HistoryItem[] {
  const current = loadHistory();
  const updated = current.map((item) =>
    item.id === id
      ? {
          ...item,
          result: {
            ...item.result,
            coverLetter,
          },
        }
      : item
  );

  writeHistory(updated);
  return updated;
}

export function clearLocalUserData(): void {
  if (!isBrowser()) return;

  try {
    window.localStorage.removeItem(PROFILE_KEY);
    window.localStorage.removeItem(PRESETS_KEY);
    window.localStorage.removeItem(HISTORY_KEY);
  } catch {
    // Игнорируем ошибки доступа
  }
}