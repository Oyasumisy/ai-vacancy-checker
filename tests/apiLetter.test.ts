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

import { OPTIONS, POST } from "@/app/api/letter/route";

const BASE_URL = "https://ai-vacancy-checker.vercel.app/api/letter";

let ipSeq = 1;
function nextIp(): string {
  ipSeq += 1;
  return `198.18.0.${ipSeq}`;
}

function makePayload(overrides: Record<string, unknown> = {}) {
  return {
    roleTitle: "Junior Manual QA",
    companyName: "NovaPay",
    strengths: ["Postman", "SQL"],
    gaps: ["Docker"],
    profile: {
      fullName: "Артем",
      skills: "Manual QA, Postman, SQL",
      experience: "Учебные проекты",
      preferences: "удалённо",
    },
    letterSettings: {
      language: "uk",
      format: "short",
    },
    tone: "friendly",
    ...overrides,
  };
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

describe("/api/letter OPTIONS", () => {
  it("allows valid origin and blocks unknown origin", async () => {
    expect(
      (
        await OPTIONS(
          new Request(BASE_URL, {
            method: "OPTIONS",
            headers: { origin: "https://ai-vacancy-checker.vercel.app" },
          })
        )
      ).status
    ).toBe(204);

    expect(
      (
        await OPTIONS(
          new Request(BASE_URL, {
            method: "OPTIONS",
            headers: { origin: "https://evil.example" },
          })
        )
      ).status
    ).toBe(403);
  });
});

describe("/api/letter POST validation & prompt", () => {
  it("handles disallowed origin, missing API key, invalid JSON, and invalid payload", async () => {
    expect(
      (
        await POST(
          makePost(makePayload(), { origin: "https://evil.example" })
        )
      ).status
    ).toBe(403);

    vi.stubEnv("GEMINI_API_KEY", "");
    const noKey = await POST(makePost(makePayload()));
    expect(noKey.status).toBe(500);
    expect((await noKey.json()).error).toContain("GEMINI_API_KEY");

    vi.stubEnv("GEMINI_API_KEY", "test-gemini-key");
    expect((await POST(makePost("{broken"))).status).toBe(400);
    expect((await POST(makePost({}))).status).toBe(400);
    expect(generateContentMock).not.toHaveBeenCalled();
  });

  it("passes fullName, language, format, and tone instructions into prompt", async () => {
    generateContentMock.mockResolvedValue({
      text: JSON.stringify({ coverLetter: "Вітаю! Пишу щодо вакансії." }),
    });

    const res1 = await POST(makePost(makePayload()));
    expect(res1.status).toBe(200);
    const prompt1 = generateContentMock.mock.calls[0][0].contents as string;
    expect(prompt1).toContain("«Артем»");
    expect(prompt1).toContain("пиши строго українською мовою");
    expect(prompt1).toContain("короткое (3–5 предложений");
    expect(prompt1).toContain("живой, открытый и прямой, но уважительный");

    const res2 = await POST(
      makePost(
        makePayload({
          profile: {
            fullName: "",
            skills: "Manual QA, SQL",
            experience: "",
            preferences: "",
          },
          letterSettings: { language: "en", format: "full" },
          tone: "concise",
        })
      )
    );
    expect(res2.status).toBe(200);
    const prompt2 = generateContentMock.mock.calls[1][0].contents as string;
    expect(prompt2).toContain("Имя кандидата не указано");
    expect(prompt2).toContain("write strictly in English");
    expect(prompt2).toContain("полное сопроводительное письмо (2–3 коротких абзаца)");
    expect(prompt2).toContain("максимально лаконичный и предметный, сразу к сути");
  });
});

describe("/api/letter normalization, SAFETY & fallback", () => {
  it("strips markdown fences, trims coverLetter, and returns meta", async () => {
    generateContentMock.mockResolvedValue({
      text:
        "```json\n" +
        JSON.stringify({ coverLetter: "   Здравствуйте, команда!   " }) +
        "\n```",
    });

    const res = await POST(makePost(makePayload()));
    expect(res.status).toBe(200);
    expect(await res.json()).toEqual({
      coverLetter: "Здравствуйте, команда!",
      meta: {
        model: "gemini-3.5-flash-lite",
        durationMs: expect.any(Number),
        attempts: 1,
        fallbackUsed: false,
      },
    });
  });

  it("returns 502 on invalid JSON or empty coverLetter", async () => {
    generateContentMock.mockResolvedValueOnce({ text: "not json" });
    const badJson = await POST(makePost(makePayload()));
    expect(badJson.status).toBe(502);
    expect((await badJson.json()).error).toBe(
      "Модель вернула невалидный JSON при генерации письма."
    );

    generateContentMock.mockResolvedValueOnce({
      text: JSON.stringify({ coverLetter: "   " }),
    });
    const emptyLetter = await POST(makePost(makePayload()));
    expect(emptyLetter.status).toBe(502);
    expect((await emptyLetter.json()).error).toBe(
      "Не удалось сформировать текст письма."
    );
  });

  it("returns 422 with SAFETY code without retrying", async () => {
    generateContentMock.mockResolvedValue({
      candidates: [{ finishReason: "SAFETY" }],
      text: "",
    });

    const res = await POST(makePost(makePayload()));
    expect(res.status).toBe(422);
    expect((await res.json()).code).toBe("SAFETY");
    expect(generateContentMock).toHaveBeenCalledTimes(1);
  });

  it("retries on 503, falls back to gemini-3.8-flash, and returns 503/429 when all fail", async () => {
    vi.useFakeTimers();
    generateContentMock
      .mockRejectedValueOnce(new Error("503 overloaded"))
      .mockRejectedValueOnce(new Error("503 UNAVAILABLE"))
      .mockResolvedValueOnce({
        text: JSON.stringify({ coverLetter: "Готовое письмо" }),
      });

    const fallbackRes = await runWithTimers(POST(makePost(makePayload())));
    expect(fallbackRes.status).toBe(200);
    expect((await fallbackRes.json()).meta).toMatchObject({
      model: "gemini-3.8-flash",
      attempts: 3,
      fallbackUsed: true,
    });

    generateContentMock.mockReset();
    generateContentMock.mockRejectedValue(new Error("503 UNAVAILABLE"));
    const res503 = await runWithTimers(POST(makePost(makePayload())));
    expect(res503.status).toBe(503);
    expect(generateContentMock).toHaveBeenCalledTimes(6);

    generateContentMock.mockReset();
    generateContentMock.mockRejectedValue(new Error("429 RESOURCE_EXHAUSTED"));
    const res429 = await runWithTimers(POST(makePost(makePayload())));
    expect(res429.status).toBe(429);
    expect(generateContentMock).toHaveBeenCalledTimes(6);
  });
});