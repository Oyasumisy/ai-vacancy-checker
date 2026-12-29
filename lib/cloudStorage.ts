import { createClient } from "@/lib/supabase/client";
import {
  loadHistory,
  loadProfile,
  loadProfilePresets,
  normalizeLastInterview,
  normalizeProfile,
  normalizeStatus,
} from "@/lib/storage";
import type {
  AnalysisResult,
  ApplicationStatus,
  HistoryItem,
  InterviewSummary,
  ProfilePreset,
  UserProfile,
} from "@/types/vacancy";

const MAX_CLOUD_PRESETS = 20;
const DEFAULT_CLOUD_HISTORY_LIMIT = 100;

const isSupabaseConfigured = Boolean(
  process.env.NEXT_PUBLIC_SUPABASE_URL &&
    process.env.NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY
);

export interface CloudProfileState {
  profile: UserProfile | null;
  presets: ProfilePreset[];
}

export interface LocalSyncPreview {
  localVacancyCount: number;
  newVacancyCount: number;
  hasLocalProfileToUpload: boolean;
  newPresetCount: number;
  hasAnythingToSync: boolean;
}

export interface MigrationResult {
  migratedVacancies: number;
  skippedVacancies: number;
  migratedProfile: boolean;
  migratedPresets: number;
}

interface StoredAnalysisPayload {
  result: AnalysisResult;
  lastInterview?: InterviewSummary;
}

interface VacancyRow {
  id: string;
  client_id: string | null;
  status: string | null;
  raw_text: string | null;
  analysis: unknown;
  notes: string | null;
  created_at: string;
}

async function getAuthContext() {
  if (!isSupabaseConfigured) return null;

  const supabase = createClient();
  const {
    data: { user },
    error,
  } = await supabase.auth.getUser();

  if (error || !user) return null;
  return { supabase, user };
}

function hasMeaningfulProfile(profile: UserProfile | null): boolean {
  if (!profile) return false;
  return Boolean(
    profile.fullName?.trim() ||
      profile.skills.trim() ||
      profile.experience.trim() ||
      profile.preferences.trim()
  );
}

function normalizePresets(raw: unknown): ProfilePreset[] {
  if (!Array.isArray(raw)) return [];

  return raw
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
    }))
    .slice(0, MAX_CLOUD_PRESETS);
}

function parseCandidateProfile(raw: unknown): CloudProfileState {
  if (!raw || typeof raw !== "object") {
    return { profile: null, presets: [] };
  }

  const obj = raw as Record<string, unknown>;

  if ("profile" in obj || "presets" in obj) {
    const candidate =
      obj.profile && typeof obj.profile === "object"
        ? normalizeProfile(obj.profile)
        : null;

    return {
      profile: hasMeaningfulProfile(candidate) ? candidate : null,
      presets: normalizePresets(obj.presets),
    };
  }

  if (
    "skills" in obj ||
    "experience" in obj ||
    "preferences" in obj ||
    "fullName" in obj
  ) {
    const legacy = normalizeProfile(obj);
    return {
      profile: hasMeaningfulProfile(legacy) ? legacy : null,
      presets: [],
    };
  }

  return { profile: null, presets: [] };
}

function extractStoredPayload(raw: unknown): {
  result: AnalysisResult | null;
  lastInterview?: InterviewSummary;
} {
  if (!raw || typeof raw !== "object") {
    return { result: null };
  }

  const obj = raw as Record<string, unknown>;

  if (obj.result && typeof obj.result === "object") {
    return {
      result: obj.result as AnalysisResult,
      lastInterview: normalizeLastInterview(obj.lastInterview),
    };
  }

  if (typeof obj.roleTitle === "string" && typeof obj.companyName === "string") {
    return {
      result: obj as unknown as AnalysisResult,
      lastInterview: undefined,
    };
  }

  return { result: null };
}

function clampScore(result: AnalysisResult): number | null {
  const rawScore =
    typeof result.fitScore === "number"
      ? result.fitScore
      : result.matchPercent;

  if (!Number.isFinite(rawScore)) return null;
  return Math.max(0, Math.min(100, Math.round(rawScore)));
}

function toVacancyRow(userId: string, item: HistoryItem) {
  const analysisPayload: StoredAnalysisPayload = {
    result: item.result,
    ...(item.lastInterview ? { lastInterview: item.lastInterview } : {}),
  };

  return {
    user_id: userId,
    client_id: item.id,
    title: item.result.roleTitle,
    company: item.result.companyName,
    status: normalizeStatus(item.status),
    score: clampScore(item.result),
    raw_text: item.vacancyPreview,
    analysis: analysisPayload,
    notes: item.notes ?? "",
    created_at: item.createdAt,
  };
}

function fromVacancyRow(row: VacancyRow): HistoryItem | null {
  const { result, lastInterview } = extractStoredPayload(row.analysis);
  if (!result) return null;

  return {
    id: row.client_id ?? row.id,
    createdAt: row.created_at,
    vacancyPreview: row.raw_text ?? "",
    result,
    status: normalizeStatus(row.status),
    notes: row.notes ?? "",
    ...(lastInterview ? { lastInterview } : {}),
  };
}

function dedupeById(items: HistoryItem[]): HistoryItem[] {
  const seen = new Set<string>();
  const result: HistoryItem[] = [];

  for (const item of items) {
    if (!item.id || seen.has(item.id)) continue;
    seen.add(item.id);
    result.push(item);
  }

  return result;
}

function generateId(): string {
  return typeof crypto !== "undefined" && typeof crypto.randomUUID === "function"
    ? crypto.randomUUID()
    : `${Date.now()}-${Math.random().toString(36).slice(2, 8)}`;
}

export async function getAuthenticatedUserId(): Promise<string | null> {
  const context = await getAuthContext();
  return context?.user.id ?? null;
}

export async function loadCloudProfileState(): Promise<CloudProfileState> {
  const context = await getAuthContext();
  if (!context) return { profile: null, presets: [] };

  const { data, error } = await context.supabase
    .from("profiles")
    .select("candidate_profile")
    .eq("id", context.user.id)
    .maybeSingle();

  if (error) throw error;
  return parseCandidateProfile(data?.candidate_profile);
}

async function writeCloudProfileState(
  state: CloudProfileState
): Promise<CloudProfileState> {
  const context = await getAuthContext();
  if (!context) {
    throw new Error("Необходимо войти в аккаунт.");
  }

  const normalizedState: CloudProfileState = {
    profile: state.profile ? normalizeProfile(state.profile) : null,
    presets: state.presets.slice(0, MAX_CLOUD_PRESETS),
  };

  const payload = {
    profile: normalizedState.profile ?? {},
    presets: normalizedState.presets,
  };

  const { data: updated, error: updateError } = await context.supabase
    .from("profiles")
    .update({ candidate_profile: payload })
    .eq("id", context.user.id)
    .select("id")
    .maybeSingle();

  if (updateError) throw updateError;

  if (!updated) {
    const { error: upsertError } = await context.supabase
      .from("profiles")
      .upsert(
        { id: context.user.id, candidate_profile: payload },
        { onConflict: "id" }
      );
    if (upsertError) throw upsertError;
  }

  return normalizedState;
}

export async function saveCloudProfile(profile: UserProfile): Promise<void> {
  const current = await loadCloudProfileState();
  await writeCloudProfileState({
    profile: normalizeProfile(profile),
    presets: current.presets,
  });
}

export async function saveCloudProfilePreset(
  name: string,
  profile: UserProfile,
  existingId?: string
): Promise<ProfilePreset[]> {
  const cleanName = name.trim() || "Профиль";
  const normalized = normalizeProfile(profile);
  const current = await loadCloudProfileState();
  const now = new Date().toISOString();

  let updated: ProfilePreset[];
  if (existingId && current.presets.some((preset) => preset.id === existingId)) {
    updated = current.presets.map((preset) =>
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
    updated = [created, ...current.presets].slice(0, MAX_CLOUD_PRESETS);
  }

  const saved = await writeCloudProfileState({
    profile: current.profile,
    presets: updated,
  });
  return saved.presets;
}

export async function deleteCloudProfilePreset(
  id: string
): Promise<ProfilePreset[]> {
  const current = await loadCloudProfileState();
  const updated = current.presets.filter((preset) => preset.id !== id);
  const saved = await writeCloudProfileState({
    profile: current.profile,
    presets: updated,
  });
  return saved.presets;
}

export async function loadCloudHistory(
  limit = DEFAULT_CLOUD_HISTORY_LIMIT
): Promise<HistoryItem[]> {
  const context = await getAuthContext();
  if (!context) return [];

  const { data, error } = await context.supabase
    .from("vacancies")
    .select("id, client_id, status, raw_text, analysis, notes, created_at")
    .eq("user_id", context.user.id)
    .order("created_at", { ascending: false })
    .limit(limit);

  if (error) throw error;

  const rows = (data ?? []) as VacancyRow[];
  return rows
    .map(fromVacancyRow)
    .filter((item): item is HistoryItem => item !== null);
}

export async function upsertCloudHistoryItem(item: HistoryItem): Promise<void> {
  const context = await getAuthContext();
  if (!context) {
    throw new Error("Необходимо войти в аккаунт.");
  }

  const { error } = await context.supabase
    .from("vacancies")
    .upsert(toVacancyRow(context.user.id, item), {
      onConflict: "user_id,client_id",
    });

  if (error) throw error;
}

export async function updateCloudHistoryMeta(
  clientId: string,
  patch: {
    status?: ApplicationStatus;
    notes?: string;
    lastInterview?: InterviewSummary;
  }
): Promise<void> {
  const context = await getAuthContext();
  if (!context) {
    throw new Error("Необходимо войти в аккаунт.");
  }

  const updatePayload: Record<string, unknown> = {};
  if (patch.status !== undefined) {
    updatePayload.status = normalizeStatus(patch.status);
  }
  if (patch.notes !== undefined) {
    updatePayload.notes = patch.notes;
  }

  if (patch.lastInterview !== undefined) {
    const { data, error: fetchError } = await context.supabase
      .from("vacancies")
      .select("analysis")
      .eq("user_id", context.user.id)
      .eq("client_id", clientId)
      .maybeSingle();

    if (fetchError) throw fetchError;
    if (!data) return;

    const existing = extractStoredPayload(data.analysis);
    if (existing.result) {
      const normalizedInterview = normalizeLastInterview(patch.lastInterview);
      const nextAnalysis: StoredAnalysisPayload = {
        result: existing.result,
        ...(normalizedInterview ? { lastInterview: normalizedInterview } : {}),
      };
      updatePayload.analysis = nextAnalysis;
    }
  }

  if (Object.keys(updatePayload).length === 0) return;

  const { error } = await context.supabase
    .from("vacancies")
    .update(updatePayload)
    .eq("user_id", context.user.id)
    .eq("client_id", clientId);

  if (error) throw error;
}

export async function updateCloudHistoryCoverLetter(
  clientId: string,
  coverLetter: string
): Promise<void> {
  const context = await getAuthContext();
  if (!context) {
    throw new Error("Необходимо войти в аккаунт.");
  }

  const { data, error: fetchError } = await context.supabase
    .from("vacancies")
    .select("analysis")
    .eq("user_id", context.user.id)
    .eq("client_id", clientId)
    .maybeSingle();

  if (fetchError) throw fetchError;
  if (!data) return;

  const existing = extractStoredPayload(data.analysis);
  if (!existing.result) return;

  const nextAnalysis: StoredAnalysisPayload = {
    result: {
      ...existing.result,
      coverLetter,
    },
    ...(existing.lastInterview ? { lastInterview: existing.lastInterview } : {}),
  };

  const { error } = await context.supabase
    .from("vacancies")
    .update({ analysis: nextAnalysis })
    .eq("user_id", context.user.id)
    .eq("client_id", clientId);

  if (error) throw error;
}

export async function deleteCloudHistoryItem(clientId: string): Promise<void> {
  const context = await getAuthContext();
  if (!context) {
    throw new Error("Необходимо войти в аккаунт.");
  }

  const { error } = await context.supabase
    .from("vacancies")
    .delete()
    .eq("user_id", context.user.id)
    .eq("client_id", clientId);

  if (error) throw error;
}

export async function clearCloudHistory(): Promise<void> {
  const context = await getAuthContext();
  if (!context) {
    throw new Error("Необходимо войти в аккаунт.");
  }

  const { error } = await context.supabase
    .from("vacancies")
    .delete()
    .eq("user_id", context.user.id);

  if (error) throw error;
}

export async function checkLocalDataToSync(): Promise<LocalSyncPreview | null> {
  const localProfile = loadProfile();
  const localPresets = loadProfilePresets();
  const localHistory = dedupeById(loadHistory());

  const hasLocalProfile = hasMeaningfulProfile(localProfile);
  if (!hasLocalProfile && localPresets.length === 0 && localHistory.length === 0) {
    return null;
  }

  const context = await getAuthContext();
  if (!context) return null;

  const [cloudProfileRes, cloudVacanciesRes] = await Promise.all([
    context.supabase
      .from("profiles")
      .select("candidate_profile")
      .eq("id", context.user.id)
      .maybeSingle(),
    context.supabase
      .from("vacancies")
      .select("client_id")
      .eq("user_id", context.user.id),
  ]);

  if (cloudProfileRes.error) throw cloudProfileRes.error;
  if (cloudVacanciesRes.error) throw cloudVacanciesRes.error;

  const cloudState = parseCandidateProfile(
    cloudProfileRes.data?.candidate_profile
  );
  const existingVacancyIds = new Set(
    (cloudVacanciesRes.data ?? [])
      .map((row) => (typeof row.client_id === "string" ? row.client_id : null))
      .filter((id): id is string => id !== null)
  );
  const existingPresetIds = new Set(cloudState.presets.map((p) => p.id));

  const newVacancyCount = localHistory.filter(
    (item) => !existingVacancyIds.has(item.id)
  ).length;
  const hasLocalProfileToUpload =
    hasLocalProfile && !hasMeaningfulProfile(cloudState.profile);
  const newPresetCount = localPresets.filter(
    (preset) => !existingPresetIds.has(preset.id)
  ).length;

  return {
    localVacancyCount: localHistory.length,
    newVacancyCount,
    hasLocalProfileToUpload,
    newPresetCount,
    hasAnythingToSync:
      newVacancyCount > 0 || hasLocalProfileToUpload || newPresetCount > 0,
  };
}

export async function migrateLocalDataToCloud(): Promise<MigrationResult> {
  const context = await getAuthContext();
  if (!context) {
    throw new Error("Необходимо войти в аккаунт.");
  }

  const localProfile = loadProfile();
  const localPresets = loadProfilePresets();
  const localHistory = dedupeById(loadHistory());

  let migratedVacancies = 0;
  let skippedVacancies = 0;

  if (localHistory.length > 0) {
    const rows = localHistory.map((item) => toVacancyRow(context.user.id, item));
    const { data: insertedRows, error: upsertError } = await context.supabase
      .from("vacancies")
      .upsert(rows, {
        onConflict: "user_id,client_id",
        ignoreDuplicates: true,
      })
      .select("client_id");

    if (upsertError) throw upsertError;

    migratedVacancies = insertedRows?.length ?? 0;
    skippedVacancies = Math.max(0, rows.length - migratedVacancies);
  }

  const cloudState = await loadCloudProfileState();
  const existingPresetIds = new Set(cloudState.presets.map((p) => p.id));
  const presetsToAdd = localPresets.filter(
    (preset) => !existingPresetIds.has(preset.id)
  );

  const shouldUploadProfile =
    hasMeaningfulProfile(localProfile) &&
    !hasMeaningfulProfile(cloudState.profile);

  let migratedPresets = 0;
  if (shouldUploadProfile || presetsToAdd.length > 0) {
    const mergedPresets = [...cloudState.presets, ...presetsToAdd].slice(
      0,
      MAX_CLOUD_PRESETS
    );
    migratedPresets = Math.max(
      0,
      mergedPresets.length - cloudState.presets.length
    );

    await writeCloudProfileState({
      profile: shouldUploadProfile ? localProfile : cloudState.profile,
      presets: mergedPresets,
    });
  }

  return {
    migratedVacancies,
    skippedVacancies,
    migratedProfile: shouldUploadProfile,
    migratedPresets,
  };
}