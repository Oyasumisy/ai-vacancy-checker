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

import { OPTIONS, POST } from "@/app/api/interview/route";

const BASE_URL = "https://ai-vacancy-checker.vercel.app/api/interview";

type ChatMessage = { role: "interviewer" | "candidate"; content: string };

let ipSeq = 1;
function nextIp(): string {
  ipSeq += 1;
  return `192.0.2.${ipSeq}`;
}

function makeMessages(candidateTurns: number): ChatMessage[] {
  const result: ChatMessage[] = [];
  for (let i = 1; i <= candidateTurns; i++) {
    result.push({
      role: "interviewer",
      content: `Вопрос ${i}: расскажи про опыт тестирования API.`,
    });
    result.push({
      role: "candidate",
      content: `Ответ ${i}: проверял эндпоинты в Postman и сверял данные через SQL.`,
    });
  }
  return result;
}

function makePayload(messages: ChatMessage[]) {
  return {
    roleTitle: "Junior Manual QA",
    companyName: "NovaPay",
    gaps: ["SQL", "Английский B1+"],
    profile: {
      fullName: "Артем",
      skills: "Manual QA, Postman, SQL",
      experience: "Учебные проекты",
      preferences: "удалённо",
    },
    messages,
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

describe("/api/interview OPTIONS", () => {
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

describe("/api/interview POST validation", () => {
  it("handles disallowed origin, missing API key, invalid JSON, and invalid payload", async () => {
    expect(
      (
        await POST(
          makePost(makePayload([]), { origin: "https://evil.example" })
        )
      ).status
    ).toBe(403);

    vi.stubEnv("GEMINI_API_KEY", "");
    const noKey = await POST(makePost(makePayload([])));
    expect(noKey.status).toBe(500);
    expect((await noKey.json()).error).toContain("GEMINI_API_KEY");

    vi.stubEnv("GEMINI_API_KEY", "test-gemini-key");
    expect((await POST(makePost("{bad-json"))).status).toBe(400);
    expect((await POST(makePost({}))).status).toBe(400);
    expect(generateContentMock).not.toHaveBeenCalled();
  });
});

describe("/api/interview turn logic & normalization", () => {
  it("forces scoreHint 0, isFinished false, and empty checklist on turn 0", async () => {
    generateContentMock.mockResolvedValue({
      text: JSON.stringify({
        feedback: "Добро пожаловать на интервью!",
        scoreHint: 88,
        nextQuestion: "Как ты пишешь тест-кейсы?",
        isFinished: true,
        checklist: ["Подтянуть SQL"],
      }),
    });

    const res = await POST(makePost(makePayload([])));
    expect(res.status).toBe(200);
    const data = await res.json();
    expect(data).toMatchObject({
      feedback: "Добро пожаловать на интервью!",
      scoreHint: 0,
      nextQuestion: "Как ты пишешь тест-кейсы?",
      isFinished: false,
      checklist: [],
      meta: {
        model: "gemini-3.5-flash-lite",
        attempts: 1,
        fallbackUsed: false,
      },
    });

    const prompt = generateContentMock.mock.calls[0][0].contents as string;
    expect(prompt).toContain("Сейчас старт интервью (0 ответов кандидата).");
    expect(prompt).toContain("Диалог ещё не начат.");
  });

  it("handles intermediate turn, clamps negative and >100 scores, and drops checklist", async () => {
    generateContentMock.mockResolvedValueOnce({
      text:
        "```json\n" +
        JSON.stringify({
          feedback: "  Нужно больше деталей.  ",
          scoreHint: "-15%",
          nextQuestion: "   ",
          isFinished: true,
          checklist: ["Лишний пункт"],
        }) +
        "\n```",
    });

    const res1 = await POST(makePost(makePayload(makeMessages(1))));
    expect(res1.status).toBe(200);
    expect(await res1.json()).toMatchObject({
      feedback: "Нужно больше деталей.",
      scoreHint: 0,
      nextQuestion:
        "Расскажи, как ты применял свои текущие навыки на учебных или личных проектах?",
      isFinished: false,
      checklist: [],
    });

    const prompt1 = generateContentMock.mock.calls[0][0].contents as string;
    expect(prompt1).toContain("Сейчас кандидат дал 1 из 5 ответов.");

    generateContentMock.mockResolvedValueOnce({
      text: JSON.stringify({
        feedback: "Отлично",
        scoreHint: 130,
        nextQuestion: "Что насчёт JOIN в SQL?",
        isFinished: false,
        checklist: [],
      }),
    });

    const res2 = await POST(makePost(makePayload(makeMessages(2))));
    expect((await res2.json()).scoreHint).toBe(100);
  });

  it("asks final 5th question on 4th candidate answer", async () => {
    generateContentMock.mockResolvedValue({
      text: JSON.stringify({
        feedback: "Хорошо",
        scoreHint: 75,
        nextQuestion: "Финальный вопрос: как приоритизируешь баги?",
        isFinished: false,
        checklist: [],
      }),
    });

    const res = await POST(makePost(makePayload(makeMessages(4))));
    expect(res.status).toBe(200);
    const prompt = generateContentMock.mock.calls[0][0].contents as string;
    expect(prompt).toContain(
      "В nextQuestion задай ФИНАЛЬНЫЙ (5-й) вопрос кандидату"
    );
  });

  it("finishes session on 5th candidate answer with trimmed checklist and fallback text", async () => {
    generateContentMock.mockResolvedValue({
      text: JSON.stringify({
        feedback: "Хороший итоговый ответ.",
        scoreHint: 82,
        nextQuestion: "",
        isFinished: false,
        checklist: ["  Повторить LEFT JOIN  ", "", "   ", "Подтянуть DevTools"],
      }),
    });

    const res = await POST(makePost(makePayload(makeMessages(5))));
    expect(res.status).toBe(200);
    expect(await res.json()).toMatchObject({
      feedback: "Хороший итоговый ответ.",
      scoreHint: 82,
      nextQuestion:
        "Спасибо за интервью! Разбор и итоговый чек-лист готовы ниже.",
      isFinished: true,
      checklist: ["Повторить LEFT JOIN", "Подтянуть DevTools"],
    });

    const prompt = generateContentMock.mock.calls[0][0].contents as string;
    expect(prompt).toContain(
      "Кандидат уже дал все 5 ответов. Это завершение сессии."
    );
  });
});

describe("/api/interview SAFETY, fallback & errors", () => {
  it("returns HTTP 200 with scoreHint 0 on SAFETY block without retrying", async () => {
    generateContentMock.mockResolvedValue({
      candidates: [{ finishReason: "SAFETY" }],
      text: "",
    });

    const ongoingRes = await POST(makePost(makePayload(makeMessages(1))));
    expect(ongoingRes.status).toBe(200);
    const ongoingData = await ongoingRes.json();
    expect(ongoingData).toMatchObject({
      scoreHint: 0,
      isFinished: false,
      checklist: [],
      meta: {
        model: "gemini-3.5-flash-lite",
        attempts: 1,
        fallbackUsed: false,
      },
    });
    expect(ongoingData.feedback).toContain("сработал фильтр безопасности");
    expect(ongoingData.nextQuestion).toContain("Давай вернёмся к вопросу");
    expect(generateContentMock).toHaveBeenCalledTimes(1);

    generateContentMock.mockReset();
    generateContentMock.mockResolvedValue({
      promptFeedback: { blockReason: "SAFETY" },
    });

    const finishedRes = await POST(makePost(makePayload(makeMessages(5))));
    expect(finishedRes.status).toBe(200);
    const finishedData = await finishedRes.json();
    expect(finishedData).toMatchObject({
      scoreHint: 0,
      isFinished: true,
      checklist: [
        "Держать деловой стиль общения и давать аргументированные ответы по сути",
      ],
    });
    expect(finishedData.nextQuestion).toContain("Интервью завершено.");
    expect(generateContentMock).toHaveBeenCalledTimes(1);
  });

  it("returns 502 on invalid JSON and falls back to gemini-3.8-flash on 503", async () => {
    generateContentMock.mockResolvedValueOnce({ text: "{broken" });
    const badJson = await POST(makePost(makePayload(makeMessages(1))));
    expect(badJson.status).toBe(502);
    expect((await badJson.json()).error).toBe(
      "Модель вернула невалидный JSON при генерации вопроса."
    );

    generateContentMock.mockReset();
    vi.useFakeTimers();
    generateContentMock
      .mockRejectedValueOnce(new Error("503 UNAVAILABLE"))
      .mockRejectedValueOnce(new Error("503 high demand"))
      .mockResolvedValueOnce({
        text: JSON.stringify({
          feedback: "Норм",
          scoreHint: 65,
          nextQuestion: "Опиши баг-репорт.",
          isFinished: false,
          checklist: [],
        }),
      });

    const fallbackRes = await runWithTimers(
      POST(makePost(makePayload(makeMessages(1))))
    );
    expect(fallbackRes.status).toBe(200);
    expect((await fallbackRes.json()).meta).toMatchObject({
      model: "gemini-3.8-flash",
      attempts: 3,
      fallbackUsed: true,
    });
  });

  it("returns custom 503 and 429 messages when all models fail", async () => {
    vi.useFakeTimers();
    generateContentMock.mockRejectedValue(new Error("503 UNAVAILABLE"));
    const res503 = await runWithTimers(
      POST(makePost(makePayload(makeMessages(1))))
    );
    expect(res503.status).toBe(503);
    expect((await res503.json()).error).toBe(
      "Модели Gemini сейчас перегружены (503). Подожди пару секунд и отправь ответ ещё раз."
    );
    expect(generateContentMock).toHaveBeenCalledTimes(6);

    generateContentMock.mockReset();
    generateContentMock.mockRejectedValue(new Error("429 RESOURCE_EXHAUSTED"));
    const res429 = await runWithTimers(
      POST(makePost(makePayload(makeMessages(1))))
    );
    expect(res429.status).toBe(429);
    expect((await res429.json()).error).toBe(
      "Превышен лимит запросов к Gemini (429). Повтори попытку чуть позже."
    );
    expect(generateContentMock).toHaveBeenCalledTimes(6);
  });
});