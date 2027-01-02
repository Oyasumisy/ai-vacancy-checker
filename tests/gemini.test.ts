import { describe, expect, it } from "vitest";
import {
  clampScore,
  formatGeminiError,
  isRetryableGeminiError,
  parseGeminiJsonObject,
} from "@/lib/gemini";

describe("clampScore", () => {
  it("clamps negative and out-of-range scores without dropping minus sign", () => {
    expect(clampScore(-10)).toBe(0);
    expect(clampScore("-10%")).toBe(0);
    expect(clampScore(140)).toBe(100);
    expect(clampScore("85%")).toBe(85);
    expect(clampScore("72.6")).toBe(73);
    expect(clampScore("Оценка: 64/100")).toBe(64);
    expect(clampScore("нет оценки")).toBe(0);
    expect(clampScore(Number.NaN)).toBe(0);
    expect(clampScore(null)).toBe(0);
  });
});

describe("parseGeminiJsonObject", () => {
  it("strips markdown fences and normalizes non-object JSON", () => {
    expect(
      parseGeminiJsonObject('  ```json\n{"fitScore": 80}\n```  ')
    ).toEqual({
      ok: true,
      data: { fitScore: 80 },
    });
    expect(parseGeminiJsonObject("[1, 2, 3]")).toEqual({ ok: true, data: {} });
    expect(parseGeminiJsonObject("null")).toEqual({ ok: true, data: {} });
    expect(parseGeminiJsonObject("{broken")).toEqual({ ok: false });
  });
});

describe("retry and error formatting helpers", () => {
  it("detects retryable Gemini errors", () => {
    expect(isRetryableGeminiError(new Error("503 UNAVAILABLE"))).toBe(true);
    expect(isRetryableGeminiError(new Error("429 RESOURCE_EXHAUSTED"))).toBe(
      true
    );
    expect(isRetryableGeminiError(new Error("Bad JSON"))).toBe(false);
  });

  it("supports custom overloaded and rate limit messages", () => {
    expect(
      formatGeminiError(new Error("503 overloaded"), "fallback", {
        overloadedMessage: "custom 503",
      })
    ).toEqual({ message: "custom 503", status: 503 });

    expect(formatGeminiError(new Error("boom"), "fallback")).toEqual({
      message: "boom",
      status: 500,
    });
  });
});