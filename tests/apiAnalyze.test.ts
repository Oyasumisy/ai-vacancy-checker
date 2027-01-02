import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const { generateContentMock } = vi.hoisted(() => ({
  generateContentMock: vi.fn(),
}));

vi.mock("@google/genai", () => ({
  GoogleGenAI: class {
    models = {
      generateContent: generateContentMock,
    };
  },
}));

import { OPTIONS, POST } from "@/app/api/analyze/route";

const BASE_URL = "https://ai-vacancy-checker.vercel.app/api/analyze";
const VALID_VACANCY =
  "Junior Manual QA Engineer (Remote). Требуются Postman, SQL, DevTools и тест-кейсы.";

let ipSeq = 1;
function nextIp(): string {
  ipSeq += 1;
  return `203.0.113.${ipSeq}`;
}

function makePost(
  body: unknown,
  headers: Record<string, string> = {}
): Request {
  return new Request(BASE_URL, {
    method: "POST",
    headers: {
      "content-type": "application/json",
      "x-forwarded-for": nextIp(),
      ...headers,
    },
    body: typeof body === "string" ? body : JSON.stringify(body),
  });
}

async function runWithTimers(promise: Promise<Response>): Promise<Response> {
  let settled = false;
  promise.then(
    () => {
      settled = true;
    },
    () => {
      settled = true;
    }
  );
  for (let i = 0; i < 20 && !settled; i++) {
    await vi.advanceTimersByTimeAsync(600);
  }
  return promise;
}

beforeEach(() => {
  vi.stubEnv("GEMINI_API_KEY", "test-gemini-key");
  generateContentMock.mockReset();
});

afterEach(() => {
  vi.unstubAllEnvs();
  vi.useRealTimers();
});

describe("/api/analyze OPTIONS", () => {
  it("allows valid origin and blocks unknown origin", async () => {
    expect(
      (await OPTIONS(
        new Request(BASE_URL, {
          method: "OPTIONS",
          headers: { origin: "https://ai-vacancy-checker.vercel.app" },
        })
      )).status
    ).toBe(204);

    expect(
      (await OPTIONS(
        new Request(BASE_URL, {
          method: "OPTIONS",
          headers: { origin: "https://evil.example" },
        })
      )).status
    ).toBe(403);
  });
});

describe("/api/analyze POST validation & prompt", () => {
  it("handles disallowed origin, missing API key, invalid JSON, and short vacancy", async () => {
    expect(
      (
        await POST(
          makePost(
            { vacancyText: VALID_VACANCY, profile: { skills: "QA" } },
            { origin: "https://evil.example" }
          )
        )
      ).status
    ).toBe(403);

    vi.stubEnv("GEMINI_API_KEY", "");
    expect(
      (
        await POST(
          makePost({ vacancyText: VALID_VACANCY, profile: { skills: "QA" } })
        )
      ).status
    ).toBe(500);

    vi.stubEnv("GEMINI_API_KEY", "test-gemini-key");
    expect((await POST(makePost("{bad"))).status).toBe(400);
    expect(
      (await POST(makePost({ vacancyText: "Коротко", profile: { skills: "QA" } })))
        .status
    ).toBe(400);
    expect(generateContentMock).not.toHaveBeenCalled();
  });

  it("includes candidate name and letterSettings (with legacy fallback) in prompt", async () => {
    generateContentMock.mockResolvedValue({
      text: JSON.stringify({
        roleTitle: "Junior QA",
        companyName: "NovaPay",
        verdict: "apply",
        fitScore: 84,
        summary: "Подходит",
        strengths: ["SQL"],
        gaps: [],
        redFlags: [],
        questionsForHr: ["Формат?"],
        coverLetter: "Доброго дня!",
      }),
    });

    const res1 = await POST(
      makePost({
        vacancyText: VALID_VACANCY,
        profile: { fullName: "Артем", skills: "SQL, Postman" },
        letterSettings: { language: "uk", format: "short" },
      })
    );
    expect(res1.status).toBe(200);
    const prompt1 = generateContentMock.mock.calls[0][0].contents as string;
    expect(prompt1).toContain("«Артем»");
    expect(prompt1).toContain("короткое (3–5 предложений)");
    expect(prompt1).toContain(": uk.");

    await POST(
      makePost({
        vacancyText: VALID_VACANCY,
        profile: { fullName: "", skills: "SQL" },
        letterLanguage: "en",
        letterFormat: "short",
      })
    );
    const prompt2 = generateContentMock.mock.calls[1][0].contents as string;
    expect(prompt2).toContain("Имя кандидата не указано");
    expect(prompt2).toContain(": en.");
  });
});

describe("/api/analyze normalization & fallback chain", () => {
  it("strips fences, normalizes verdicts/scores, and drops blank array items", async () => {
    generateContentMock.mockResolvedValueOnce({
      text:
        "```json\n" +
        JSON.stringify({
          roleTitle: "  ",
          companyName: "",
          verdict: "Стоит откликнуться",
          fitScore: "85%",
          summary: "  Хорошее совпадение  ",
          strengths: [" SQL ", "", "Postman"],
          gaps: "not-an-array",
          redFlags: [],
          questionsForHr: [" Как устроен онбординг? "],
          coverLetter: "  Привет!  ",
        }) +
        "\n```",
    });

    const res = await POST(
      makePost({ vacancyText: VALID_VACANCY, profile: { skills: "SQL" } })
    );
    expect(res.status).toBe(200);
    const data = await res.json();
    expect(data).toMatchObject({
      roleTitle: "Не указана",
      companyName: "Не указана",
      verdict: "apply",
      fitScore: 85,
      matchPercent: 85,
      summary: "Хорошее совпадение",
      strengths: ["SQL", "Postman"],
      gaps: [],
      questionsForHr: ["Как устроен онбординг?"],
      coverLetter: "Привет!",
    });

    generateContentMock.mockResolvedValueOnce({
      text: JSON.stringify({
        roleTitle: "QA",
        companyName: "Corp",
        verdict: "неизвестно",
        matchPercent: 140,
        coverLetter: "Hi",
      }),
    });
    const clamped = await (
      await POST(
        makePost({ vacancyText: VALID_VACANCY, profile: { skills: "SQL" } })
      )
    ).json();
    expect(clamped.verdict).toBe("maybe");
    expect(clamped.fitScore).toBe(100);
    expect(clamped.matchPercent).toBe(100);
  });

  it("returns 502 on invalid JSON and 422 on SAFETY block without retrying", async () => {
    generateContentMock.mockResolvedValueOnce({ text: "{not json" });
    expect(
      (
        await POST(
          makePost({ vacancyText: VALID_VACANCY, profile: { skills: "QA" } })
        )
      ).status
    ).toBe(502);

    generateContentMock.mockReset();
    generateContentMock.mockResolvedValue({
      promptFeedback: { blockReason: "SAFETY" },
    });
    const safety = await POST(
      makePost({ vacancyText: VALID_VACANCY, profile: { skills: "QA" } })
    );
    expect(safety.status).toBe(422);
    expect((await safety.json()).code).toBe("SAFETY");
    expect(generateContentMock).toHaveBeenCalledTimes(1);
  });

  it("retries on 503, falls back to gemini-3.8-flash, and skips retry on non-retryable error", async () => {
    vi.useFakeTimers();
    generateContentMock
      .mockRejectedValueOnce(new Error("503 high demand"))
      .mockRejectedValueOnce(new Error("503 UNAVAILABLE"))
      .mockResolvedValueOnce({
        text: JSON.stringify({
          roleTitle: "QA",
          companyName: "Corp",
          verdict: "ризик",
          fitScore: 55,
          coverLetter: "Hi",
        }),
      });

    const fallbackRes = await runWithTimers(
      POST(makePost({ vacancyText: VALID_VACANCY, profile: { skills: "QA" } }))
    );
    expect(fallbackRes.status).toBe(200);
    const fallbackData = await fallbackRes.json();
    expect(fallbackData.verdict).toBe("risk");
    expect(fallbackData.meta).toMatchObject({
      model: "gemini-3.8-flash",
      attempts: 3,
      fallbackUsed: true,
    });

    generateContentMock.mockReset();
    generateContentMock
      .mockRejectedValueOnce(new Error("Bad model state"))
      .mockResolvedValueOnce({
        text: JSON.stringify({
          roleTitle: "QA",
          companyName: "Corp",
          verdict: "пропустить",
          fitScore: 20,
          coverLetter: "Hi",
        }),
      });

    const skipRetry = await POST(
      makePost({ vacancyText: VALID_VACANCY, profile: { skills: "QA" } })
    );
    const skipRetryData = await skipRetry.json();
    expect(skipRetry.status).toBe(200);
    expect(skipRetryData.verdict).toBe("skip");
    expect(skipRetryData.meta).toMatchObject({
      model: "gemini-3.8-flash",
      attempts: 2,
      fallbackUsed: true,
    });
  });

  it("returns 503 or 429 when every model fails", async () => {
    vi.useFakeTimers();
    generateContentMock.mockRejectedValue(new Error("503 UNAVAILABLE"));
    const res503 = await runWithTimers(
      POST(makePost({ vacancyText: VALID_VACANCY, profile: { skills: "QA" } }))
    );
    expect(res503.status).toBe(503);
    expect(generateContentMock).toHaveBeenCalledTimes(6);

    generateContentMock.mockReset();
    generateContentMock.mockRejectedValue(new Error("429 RESOURCE_EXHAUSTED"));
    const res429 = await runWithTimers(
      POST(makePost({ vacancyText: VALID_VACANCY, profile: { skills: "QA" } }))
    );
    expect(res429.status).toBe(429);
    expect(generateContentMock).toHaveBeenCalledTimes(6);
  });
});