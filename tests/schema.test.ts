import { describe, expect, it } from "vitest";
import {
  PROFILE_PARSE_MAX_PDF_BASE64_CHARS,
  PROFILE_PARSE_MAX_TEXT_CHARS,
  analysisResultSchema,
  analyzeRequestSchema,
  interviewResponseSchema,
  parsedProfileResultSchema,
  profileParseRequestSchema,
  profileSchema,
} from "@/lib/schema";

describe("profileSchema", () => {
  it("applies default empty strings when optional fields are omitted", () => {
    const parsed = profileSchema.safeParse({ skills: "  JS  " });
    expect(parsed.success).toBe(true);
    if (parsed.success) {
      expect(parsed.data).toEqual({
        fullName: "",
        skills: "JS",
        experience: "",
        preferences: "",
      });
    }
  });

  it("rejects skills shorter than 2 characters after trim", () => {
    expect(profileSchema.safeParse({ skills: " J " }).success).toBe(false);
  });
});

describe("analyzeRequestSchema", () => {
  it("enforces minimum vacancyText length of 20 after trim", () => {
    const tooShort = analyzeRequestSchema.safeParse({
      vacancyText: " ".repeat(10) + "a".repeat(19),
      profile: { skills: "QA" },
    });
    expect(tooShort.success).toBe(false);

    const exactMin = analyzeRequestSchema.safeParse({
      vacancyText: "a".repeat(20),
      profile: { skills: "QA" },
    });
    expect(exactMin.success).toBe(true);
  });
});

describe("analysisResultSchema", () => {
  it("fills array and summary defaults for a valid payload", () => {
    const parsed = analysisResultSchema.safeParse({
      roleTitle: "Junior QA",
      companyName: "NovaPay",
      verdict: "maybe",
      fitScore: 70,
      matchPercent: 72,
      coverLetter: "Здравствуйте!",
    });

    expect(parsed.success).toBe(true);
    if (parsed.success) {
      expect(parsed.data.summary).toBe("");
      expect(parsed.data.strengths).toEqual([]);
      expect(parsed.data.gaps).toEqual([]);
      expect(parsed.data.redFlags).toEqual([]);
      expect(parsed.data.questionsForHr).toEqual([]);
    }
  });

  it("rejects missing fitScore, out-of-range scores, and unknown verdict", () => {
    const base = {
      roleTitle: "Junior QA",
      companyName: "NovaPay",
      verdict: "apply",
      matchPercent: 80,
      coverLetter: "Hi",
    };

    expect(analysisResultSchema.safeParse(base).success).toBe(false);
    expect(
      analysisResultSchema.safeParse({ ...base, fitScore: 101 }).success
    ).toBe(false);
    expect(
      analysisResultSchema.safeParse({ ...base, fitScore: -1 }).success
    ).toBe(false);
    expect(
      analysisResultSchema.safeParse({
        ...base,
        fitScore: 80,
        verdict: "hire",
      }).success
    ).toBe(false);
  });
});

describe("profileParseRequestSchema", () => {
  it("validates text mode boundaries after trim", () => {
    expect(
      profileParseRequestSchema.safeParse({
        mode: "text",
        text: " ".repeat(10) + "a".repeat(29),
      }).success
    ).toBe(false);

    expect(
      profileParseRequestSchema.safeParse({
        mode: "text",
        text: "a".repeat(30),
      }).success
    ).toBe(true);

    expect(
      profileParseRequestSchema.safeParse({
        mode: "text",
        text: "a".repeat(PROFILE_PARSE_MAX_TEXT_CHARS + 1),
      }).success
    ).toBe(false);
  });

  it("validates pdf mimeType and base64 limits", () => {
    expect(
      profileParseRequestSchema.safeParse({
        mode: "pdf",
        mimeType: "text/plain",
        dataBase64: "JVBERi0xLjQK",
      }).success
    ).toBe(false);

    expect(
      profileParseRequestSchema.safeParse({
        mode: "pdf",
        mimeType: "application/pdf",
        dataBase64: "",
      }).success
    ).toBe(false);

    expect(
      profileParseRequestSchema.safeParse({
        mode: "pdf",
        mimeType: "application/pdf",
        dataBase64: "a".repeat(PROFILE_PARSE_MAX_PDF_BASE64_CHARS + 1),
      }).success
    ).toBe(false);

    expect(
      profileParseRequestSchema.safeParse({
        mode: "pdf",
        fileName: "resume.pdf",
        mimeType: "application/pdf",
        dataBase64: "JVBERi0xLjQK",
      }).success
    ).toBe(true);
  });
});

describe("parsedProfileResultSchema", () => {
  it("accepts valid parsed profile and enforces field/array limits", () => {
    const valid = {
      fullName: "Артем",
      skills: "SQL, Postman, Playwright",
      experience: "Студент 4 курса КН",
      preferences: "удалённо",
      suggestedPresetName: "Junior QA",
      warnings: ["Не найден уровень английского"],
    };

    expect(parsedProfileResultSchema.safeParse(valid).success).toBe(true);
    expect(
      parsedProfileResultSchema.safeParse({
        ...valid,
        fullName: "а".repeat(121),
      }).success
    ).toBe(false);
    expect(
      parsedProfileResultSchema.safeParse({
        ...valid,
        warnings: ["1", "2", "3", "4", "5", "6"],
      }).success
    ).toBe(false);
  });
});

describe("interviewResponseSchema", () => {
  it("applies defaults and validates scoreHint bounds", () => {
    const parsed = interviewResponseSchema.safeParse({
      feedback: "Хороший ответ",
      scoreHint: 85,
      nextQuestion: "Как работают индексы в SQL?",
    });

    expect(parsed.success).toBe(true);
    if (parsed.success) {
      expect(parsed.data.isFinished).toBe(false);
      expect(parsed.data.checklist).toEqual([]);
    }

    expect(
      interviewResponseSchema.safeParse({
        feedback: "Хороший ответ",
        scoreHint: 120,
        nextQuestion: "?",
      }).success
    ).toBe(false);
  });
});