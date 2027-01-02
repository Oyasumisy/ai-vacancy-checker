import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import {
  deleteProfilePreset,
  exportTelemetryAsCsv,
  importHistoryFromJson,
  loadHistory,
  loadProfilePresets,
  normalizeLastInterview,
  normalizeProfile,
  normalizeStatus,
  recordTelemetry,
  saveHistoryItem,
  saveProfilePreset,
  updateHistoryCoverLetter,
} from "@/lib/storage";
import type { AnalysisResult } from "@/types/vacancy";

function createMemoryStorage(): Storage {
  const store = new Map<string, string>();
  return {
    get length() {
      return store.size;
    },
    clear() {
      store.clear();
    },
    getItem(key: string) {
      return store.has(key) ? (store.get(key) ?? null) : null;
    },
    key(index: number) {
      return Array.from(store.keys())[index] ?? null;
    },
    removeItem(key: string) {
      store.delete(key);
    },
    setItem(key: string, value: string) {
      store.set(key, String(value));
    },
  };
}

const sampleResult: AnalysisResult = {
  roleTitle: "Junior QA Engineer",
  companyName: "TestCorp",
  verdict: "apply",
  fitScore: 85,
  matchPercent: 85,
  summary: "Хорошее совпадение",
  strengths: ["SQL"],
  gaps: [],
  redFlags: [],
  questionsForHr: ["Есть ли ментор?"],
  coverLetter: "Здравствуйте!",
};

beforeEach(() => {
  vi.stubGlobal("window", { localStorage: createMemoryStorage() });
});

afterEach(() => {
  vi.unstubAllGlobals();
});

describe("normalizers", () => {
  it("normalizes application statuses with draft fallback", () => {
    expect(normalizeStatus("interview")).toBe("interview");
    expect(normalizeStatus("unknown")).toBe("draft");
    expect(normalizeStatus(123)).toBe("draft");
  });

  it("normalizes malformed profile fields to empty strings", () => {
    expect(normalizeProfile({ skills: "SQL", experience: 42 })).toEqual({
      fullName: "",
      skills: "SQL",
      experience: "",
      preferences: "",
    });
  });

  it("clamps and validates lastInterview summary", () => {
    const normalized = normalizeLastInterview({
      averageScore: 140.4,
      answersCount: 3.6,
      finishedAt: "2027-01-02T00:00:00.000Z",
      checklist: [" SQL ", "", "DevTools"],
    });
    expect(normalized).toEqual({
      averageScore: 100,
      answersCount: 4,
      finishedAt: "2027-01-02T00:00:00.000Z",
      checklist: ["SQL", "DevTools"],
    });

    expect(
      normalizeLastInterview({ averageScore: 50, answersCount: -1 })
    ).toBeUndefined();
    expect(
      normalizeLastInterview({ averageScore: Number.NaN, answersCount: 2 })
    ).toBeUndefined();
  });
});

describe("presets and history", () => {
  it("saves, updates, deletes presets and enforces max limit of 10", () => {
    saveProfilePreset("   ", {
      fullName: "",
      skills: "SQL",
      experience: "",
      preferences: "",
    });
    const first = loadProfilePresets();
    expect(first).toHaveLength(1);
    expect(first[0].name).toBe("Профиль");

    saveProfilePreset(
      "QA Manual",
      {
        fullName: "",
        skills: "SQL, Postman",
        experience: "",
        preferences: "",
      },
      first[0].id
    );
    expect(loadProfilePresets()[0].name).toBe("QA Manual");

    for (let i = 0; i < 12; i++) {
      saveProfilePreset(`Preset ${i}`, {
        fullName: "",
        skills: "JS",
        experience: "",
        preferences: "",
      });
    }
    expect(loadProfilePresets()).toHaveLength(10);

    const remaining = deleteProfilePreset(loadProfilePresets()[0].id);
    expect(remaining).toHaveLength(9);
  });

  it("truncates vacancyPreview, updates coverLetter, and enforces max history of 25", () => {
    saveHistoryItem(`   ${"word ".repeat(50)}`, sampleResult);
    const items = loadHistory();
    expect(items).toHaveLength(1);
    expect(items[0].vacancyPreview.length).toBe(160);
    expect(items[0].vacancyPreview.includes("  ")).toBe(false);

    updateHistoryCoverLetter(items[0].id, "Новое письмо");
    expect(loadHistory()[0].result.coverLetter).toBe("Новое письмо");

    for (let i = 0; i < 30; i++) {
      saveHistoryItem(`Vacancy ${i}`, sampleResult);
    }
    expect(loadHistory()).toHaveLength(25);
  });

  it("imports history JSON arrays/objects and rejects invalid payloads", () => {
    expect(() => importHistoryFromJson("{}")).toThrow();

    const payload = JSON.stringify({
      items: [
        {
          id: "imp-1",
          createdAt: "2027-01-01T00:00:00.000Z",
          vacancyPreview: "Test",
          result: sampleResult,
          status: "applied",
          notes: "",
        },
      ],
    });

    expect(importHistoryFromJson(payload)).toEqual({ imported: 1, total: 1 });
    expect(importHistoryFromJson(payload)).toEqual({ imported: 0, total: 1 });

    const arrayPayload = JSON.stringify([
      {
        id: "imp-2",
        createdAt: "2027-01-02T00:00:00.000Z",
        vacancyPreview: "Second",
        result: sampleResult,
      },
    ]);
    expect(importHistoryFromJson(arrayPayload)).toEqual({
      imported: 1,
      total: 2,
    });
  });
});

describe("exportTelemetryAsCsv", () => {
  it("neutralizes formula-injection prefixes and escapes double quotes", () => {
    recordTelemetry({
      endpoint: "analyze",
      model: "=1+1",
      durationMs: 1200,
      ok: false,
      errorCode: '@SUM("A1")',
    });
    recordTelemetry({
      endpoint: "letter",
      model: "-danger",
      durationMs: 400,
      ok: true,
    });

    const lines = exportTelemetryAsCsv().split("\n");
    expect(lines[0]).toBe(
      "timestamp,endpoint,model,duration_ms,ok,attempts,fallback_used,error_code"
    );
    expect(lines[1]).toContain('"\'-danger"');
    expect(lines[2]).toContain('"\'=1+1"');
    expect(lines[2]).toContain('"\'@SUM(""A1"")"');
  });
});