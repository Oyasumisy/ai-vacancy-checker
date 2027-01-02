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

import { OPTIONS, POST } from "@/app/api/profile/parse/route";

const BASE_URL = "https://ai-vacancy-checker.vercel.app/api/profile/parse";
const VALID_RESUME_TEXT =
  "Junior Manual QA Engineer. Навыки: тест-кейсы, чек-листы, Postman, SQL, DevTools. Ищу удалённую работу.";

let ipSeq = 1;
function nextIp(): string {
  ipSeq += 1;
  return `198.51.100.${ipSeq}`;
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

describe("/api/profile/parse OPTIONS", () => {
  it("allows valid origin and rejects unknown origin", async () => {
    const okRes = await OPTIONS(
      new Request(BASE_URL, {
        method: "OPTIONS",
        headers: { origin: "https://ai-vacancy-checker.vercel.app" },
      })
    );
    expect(okRes.status).toBe(204);

    const badRes = await OPTIONS(
      new Request(BASE_URL, {
        method: "OPTIONS",
        headers: { origin: "https://evil.example" },
      })
    );
    expect(badRes.status).toBe(403);
  });
});

describe("/api/profile/parse POST validation & PDF checks", () => {
  it("returns 403 for disallowed origin without calling Gemini", async () => {
    const res = await POST(
      makePost(
        { mode: "text", text: VALID_RESUME_TEXT },
        { origin: "https://evil.example" }
      )
    );
    expect(res.status).toBe(403);
    expect(generateContentMock).not.toHaveBeenCalled();
  });

  it("returns 500 when GEMINI_API_KEY is missing", async () => {
    vi.stubEnv("GEMINI_API_KEY", "");
    const res = await POST(makePost({ mode: "text", text: VALID_RESUME_TEXT }));
    expect(res.status).toBe(500);
    const data = await res.json();
    expect(data.error).toContain("GEMINI_API_KEY");
  });

  it("returns 400 on invalid JSON body and short resume text", async () => {
    const badJson = await POST(makePost("{broken"));
    expect(badJson.status).toBe(400);

    const tooShort = await POST(
      makePost({ mode: "text", text: "Короткий текст" })
    );
    expect(tooShort.status).toBe(400);
    expect(generateContentMock).not.toHaveBeenCalled();
  });

  it("returns 413 when raw body exceeds MAX_BODY_BYTES", async () => {
    const oversized = JSON.stringify({
      mode: "text",
      text: "a".repeat(4_300_001),
    });
    const res = await POST(makePost(oversized));
    expect(res.status).toBe(413);
    expect(generateContentMock).not.toHaveBeenCalled();
  });

  it("rejects corrupted base64 and non-PDF signature with 400", async () => {
    const corrupted = await POST(
      makePost({
        mode: "pdf",
        mimeType: "application/pdf",
        dataBase64: "not-valid-base64!!!",
      })
    );
    expect(corrupted.status).toBe(400);
    const corruptedBody = await corrupted.json();
    expect(corruptedBody.error).toContain("некорректный base64");

    const fakePdf = await POST(
      makePost({
        mode: "pdf",
        mimeType: "application/pdf",
        dataBase64: Buffer.from("Hello, I am a PNG").toString("base64"),
      })
    );
    expect(fakePdf.status).toBe(400);
    const fakePdfBody = await fakePdf.json();
    expect(fakePdfBody.error).toBe(
      "Загруженный файл не является корректным PDF-документом."
    );
    expect(generateContentMock).not.toHaveBeenCalled();
  });

  it("rejects PDF larger than 3 MiB with 413", async () => {
    const buf = Buffer.alloc(3 * 1024 * 1024 + 3, 0);
    buf.write("%PDF-", 0, "ascii");
    const res = await POST(
      makePost({
        mode: "pdf",
        mimeType: "application/pdf",
        dataBase64: buf.toString("base64"),
      })
    );
    expect(res.status).toBe(413);
    const data = await res.json();
    expect(data.error).toBe("PDF-файл превышает лимит 3 МБ.");
  });

  it("strips data URI prefix from valid PDF and sends inlineData to Gemini", async () => {
    const cleanPdfBase64 = Buffer.from("%PDF-1.7\n1 0 obj\n").toString(
      "base64"
    );
    generateContentMock.mockResolvedValue({
      text: JSON.stringify({
        fullName: "Артем",
        skills: "Manual QA, SQL",
        experience: "Студент 4 курса",
        preferences: "удалённо",
        suggestedPresetName: "Junior QA",
        warnings: [],
      }),
    });

    const res = await POST(
      makePost({
        mode: "pdf",
        fileName: "cv.pdf",
        mimeType: "application/pdf",
        dataBase64: `data:application/pdf;base64,${cleanPdfBase64}`,
      })
    );
    expect(res.status).toBe(200);
    const data = await res.json();
    expect(data.meta).toMatchObject({
      model: "gemini-3.5-flash-lite",
      attempts: 1,
      fallbackUsed: false,
    });

    const callArg = generateContentMock.mock.calls[0][0];
    expect(callArg.contents[0].parts[0]).toEqual({
      inlineData: {
        mimeType: "application/pdf",
        data: cleanPdfBase64,
      },
    });
    expect(callArg.contents[0].parts[1].text).toContain("PDF-файл (cv.pdf)");
  });
});

describe("/api/profile/parse Gemini handling & fallback chain", () => {
  it("strips markdown fences, normalizes multiline fields, and caps warnings at 5", async () => {
    generateContentMock.mockResolvedValue({
      text:
        "```json\n" +
        JSON.stringify({
          fullName: "  Артем\n  Ракітенко  ",
          skills: "SQL,\nPostman",
          experience: "Учебные\nпроекты",
          preferences: "",
          suggestedPresetName: "Manual QA",
          warnings: ["w1", "w2", "w3", "w4", "w5", "w6"],
        }) +
        "\n```",
    });

    const res = await POST(makePost({ mode: "text", text: VALID_RESUME_TEXT }));
    expect(res.status).toBe(200);
    const data = await res.json();
    expect(data.profile).toEqual({
      fullName: "Артем Ракітенко",
      skills: "SQL, Postman",
      experience: "Учебные проекты",
      preferences: "",
    });
    expect(data.warnings).toEqual(["w1", "w2", "w3", "w4", "w5"]);
  });

  it("returns 502 on invalid JSON and 422 on empty extracted profile", async () => {
    generateContentMock.mockResolvedValueOnce({ text: "not valid json" });
    const badJson = await POST(
      makePost({ mode: "text", text: VALID_RESUME_TEXT })
    );
    expect(badJson.status).toBe(502);

    generateContentMock.mockResolvedValueOnce({
      text: JSON.stringify({
        fullName: "",
        skills: "",
        experience: "",
        preferences: "удалённо",
        warnings: [],
      }),
    });
    const empty = await POST(
      makePost({ mode: "text", text: VALID_RESUME_TEXT })
    );
    expect(empty.status).toBe(422);
  });

  it("returns 422 with SAFETY code and does not retry", async () => {
    generateContentMock.mockResolvedValue({
      candidates: [{ finishReason: "SAFETY" }],
      text: "",
    });

    const res = await POST(makePost({ mode: "text", text: VALID_RESUME_TEXT }));
    expect(res.status).toBe(422);
    const data = await res.json();
    expect(data.code).toBe("SAFETY");
    expect(generateContentMock).toHaveBeenCalledTimes(1);
  });

  it("retries once on 503 and falls back to gemini-3.8-flash", async () => {
    vi.useFakeTimers();
    generateContentMock
      .mockRejectedValueOnce(new Error("503 UNAVAILABLE"))
      .mockRejectedValueOnce(new Error("503 overloaded"))
      .mockResolvedValueOnce({
        text: JSON.stringify({
          fullName: "Артем",
          skills: "QA, SQL",
          experience: "Учебные проекты",
          preferences: "",
          suggestedPresetName: "QA",
          warnings: [],
        }),
      });

    const res = await runWithTimers(
      POST(makePost({ mode: "text", text: VALID_RESUME_TEXT }))
    );
    expect(res.status).toBe(200);
    const data = await res.json();
    expect(data.meta).toMatchObject({
      model: "gemini-3.8-flash",
      attempts: 3,
      fallbackUsed: true,
    });
    expect(
      generateContentMock.mock.calls.map((c) => c[0].model)
    ).toEqual([
      "gemini-3.5-flash-lite",
      "gemini-3.5-flash-lite",
      "gemini-3.8-flash",
    ]);
  });

  it("skips retry on non-retryable error and moves to next model", async () => {
    generateContentMock
      .mockRejectedValueOnce(new Error("Unexpected internal error"))
      .mockResolvedValueOnce({
        text: JSON.stringify({
          fullName: "",
          skills: "SQL",
          experience: "",
          preferences: "",
          suggestedPresetName: "QA",
          warnings: [],
        }),
      });

    const res = await POST(makePost({ mode: "text", text: VALID_RESUME_TEXT }));
    expect(res.status).toBe(200);
    const data = await res.json();
    expect(data.meta).toMatchObject({
      model: "gemini-3.8-flash",
      attempts: 2,
      fallbackUsed: true,
    });
  });

  it("returns 503 or 429 when all models in fallback chain fail", async () => {
    vi.useFakeTimers();
    generateContentMock.mockRejectedValue(new Error("503 UNAVAILABLE"));
    const res503 = await runWithTimers(
      POST(makePost({ mode: "text", text: VALID_RESUME_TEXT }))
    );
    expect(res503.status).toBe(503);
    expect(generateContentMock).toHaveBeenCalledTimes(6);

    generateContentMock.mockReset();
    generateContentMock.mockRejectedValue(new Error("429 RESOURCE_EXHAUSTED"));
    const res429 = await runWithTimers(
      POST(makePost({ mode: "text", text: VALID_RESUME_TEXT }))
    );
    expect(res429.status).toBe(429);
    expect(generateContentMock).toHaveBeenCalledTimes(6);
  });
});