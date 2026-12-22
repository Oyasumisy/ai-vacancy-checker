import { NextResponse } from "next/server";
import { GoogleGenAI } from "@google/genai";
import { z } from "zod";
import { guardApiRequest, handleOptions } from "@/lib/apiSecurity";
import { interviewRequestSchema } from "@/lib/schema";

const MODELS = [
  "gemini-3.5-flash-lite",
  "gemini-3.8-flash",
  "gemini-4-hydrogen",
] as const;

const MAX_ANSWERS = 5;

const interviewOutputSchema = z.object({
  feedback: z.string(),
  scoreHint: z.number().min(0).max(100),
  nextQuestion: z.string().min(1),
  isFinished: z.boolean(),
  checklist: z.array(z.string()).default([]),
});

const sleep = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms));

function isRetryableError(err: unknown): boolean {
  const msg = err instanceof Error ? err.message : String(err ?? "");
  return (
    msg.includes("503") ||
    msg.includes("429") ||
    msg.includes("UNAVAILABLE") ||
    msg.includes("RESOURCE_EXHAUSTED") ||
    msg.includes("high demand") ||
    msg.includes("overloaded")
  );
}

function formatInterviewError(err: unknown): {
  message: string;
  status: number;
} {
  const raw = err instanceof Error ? err.message : String(err ?? "");
  if (
    raw.includes("503") ||
    raw.includes("UNAVAILABLE") ||
    raw.includes("high demand") ||
    raw.includes("overloaded")
  ) {
    return {
      message:
        "Модели Gemini сейчас перегружены (503). Подожди пару секунд и отправь ответ ещё раз.",
      status: 503,
    };
  }

  if (raw.includes("429") || raw.includes("RESOURCE_EXHAUSTED")) {
    return {
      message:
        "Превышен лимит запросов к Gemini (429). Повтори попытку чуть позже.",
      status: 429,
    };
  }

  return {
    message: raw || "Ошибка симулятора собеседования.",
    status: 500,
  };
}

function toStringArray(value: unknown): string[] {
  if (!Array.isArray(value)) return [];
  return value.map((item) => String(item).trim()).filter(Boolean);
}

export async function OPTIONS(req: Request) {
  return handleOptions(req);
}

export async function POST(req: Request) {
  const guard = guardApiRequest(req, {
    bucket: "interview",
    limit: 30,
    windowMs: 60_000,
  });
  if (!guard.ok) return guard.response;
  const headers = guard.headers;

  const startedAt = Date.now();

  try {
    const apiKey = process.env.GEMINI_API_KEY;
    if (!apiKey) {
      return NextResponse.json(
        { error: "Не найден GEMINI_API_KEY в переменных окружения." },
        { status: 500, headers }
      );
    }

    let body: unknown;
    try {
      body = await req.json();
    } catch {
      return NextResponse.json(
        { error: "Некорректный JSON в теле запроса." },
        { status: 400, headers }
      );
    }

    const parsed = interviewRequestSchema.safeParse(body);
    if (!parsed.success) {
      return NextResponse.json(
        { error: "Некорректные данные для симулятора собеседования." },
        { status: 400, headers }
      );
    }

    const { roleTitle, companyName, gaps, profile, messages } = parsed.data;
    const candidateTurns = messages.filter((m) => m.role === "candidate").length;
    const shouldFinishNow = candidateTurns >= MAX_ANSWERS;

    const transcript =
      messages.length > 0
        ? messages
            .map(
              (m) =>
                `${m.role === "interviewer" ? "Интервьюер" : "Кандидат"}: ${m.content}`
            )
            .join("\n")
        : "Диалог ещё не начат. Задай первый вопрос кандидату.";

    const stageInstruction =
      candidateTurns === 0
        ? [
            "Сейчас старт интервью (0 ответов кандидата).",
            "В feedback напиши короткое приветствие-настрой (1 предложение).",
            "scoreHint поставь строго 0.",
            "В nextQuestion задай первый конкретный вопрос кандидату по самому важному пробелу вакансии.",
            "isFinished: false, checklist: [].",
          ].join(" ")
        : shouldFinishNow
          ? [
              `Кандидат уже дал все ${MAX_ANSWERS} ответов. Это завершение сессии.`,
              "В feedback коротко и честно разбери последний ответ (сильные стороны, чего не хватило, и если есть заметные опечатки/шероховатости в формулировках — аккуратно укажи на них).",
              "scoreHint: целое число 0..100 за последний ответ.",
              "В nextQuestion напиши короткое завершающее сообщение с благодарностью за интервью БЕЗ нового вопроса.",
              "isFinished: true.",
              "В checklist верни 0–5 конкретных пунктов: ЧТО ЕЩЁ осталось подтянуть перед реальным собеседованием. Опирайся на всю историю диалога: если кандидат уже уверенно закрыл какой-то пробел (например, объяснил SQL или свой уровень английского), НЕ дублируй его целиком — либо убери, либо сузь до конкретного нюанса.",
            ].join(" ")
          : [
              `Сейчас кандидат дал ${candidateTurns} из ${MAX_ANSWERS} ответов.`,
              "В feedback коротко и честно разбери последний ответ кандидата (что хорошо, чего не хватило, как усилить; при заметных опечатках — мягко отметь).",
              "scoreHint: целое число 0..100 за последний ответ.",
              candidateTurns === MAX_ANSWERS - 1
                ? "В nextQuestion задай ФИНАЛЬНЫЙ (5-й) вопрос кандидату по ещё не проверенному пробелу или практическому сценарию."
                : "В nextQuestion задай следующий конкретный вопрос кандидату по ещё не закрытому пробелу вакансии или практической ситуации.",
              "isFinished: false, checklist: [].",
            ].join(" ");

    const prompt = `
Ты — технический и HR-интервьюер, представляющий компанию "${companyName}", проводишь собеседование на позицию "${roleTitle}".

Строгие правила роли:
- Ты ВСЕГДА говоришь от лица компании ("мы", "у нас в команде") и обращаешься к кандидату ("ты").
- ЗАПРЕЩЕНО задавать вопросы, адресованные представителю компании (например: "предусмотрено ли в вашей компании обучение/менторство?", "какие у вас процессы?", "есть ли у вас соцпакет?"). Спрашивай ТОЛЬКО про опыт, знания, подход, готовность и действия самого кандидата.
- Опирайся на реальные ответы из переписки, не повторяй уже заданные вопросы.
- Пиши на русском языке (даже если кандидат ответил на английском — разбирай и продолжай на русском).
- Будь честным и строгим в оценке scoreHint (не завышай баллы из вежливости и не выдумывай сильные стороны там, где их нет):
  * 0–10: мат, хамство, оффтоп/шутка вместо ответа (например, "пойду сделаю кофе") или пустая отписка.
  * 11–30: одно слово или фраза без сути и примеров ("да, конечно", "знания", "просто попробовать").
  * 31–60: общий ответ по теме, но без конкретики, инструментов и примеров.
  * 61–80: нормальный предметный ответ с логикой или примером.
  * 81–100: сильный, структурированный ответ с конкретным опытом и деталями.
  * Если кандидат не ответил на вопрос, ставь scoreHint 0 и в feedback мягко укажи на это.

Профиль кандидата:
- Навыки: ${profile.skills || "не указаны"}
- Опыт: ${profile.experience || "джуниор / без коммерческого опыта"}
- Ограничения и пожелания: ${profile.preferences || "нет"}

Исходные пробелы и риски по вакансии:
${gaps.join("; ") || "не выделены"}

История диалога:
${transcript}

Задача на этот ход:
${stageInstruction}

Верни СТРОГО валидный JSON без markdown-обёртки:
{
  "feedback": string,
  "scoreHint": number,
  "nextQuestion": string,
  "isFinished": boolean,
  "checklist": string[]
}
`.trim();

    const ai = new GoogleGenAI({ apiKey });
    let usedModel: string | null = null;
    let rawText = "";
    let lastError: unknown = null;
    let totalAttempts = 0;

    for (const model of MODELS) {
      for (let attempt = 0; attempt < 2; attempt++) {
        totalAttempts += 1;
        try {
          const response = await ai.models.generateContent({
            model,
            contents: prompt,
            config: { responseMimeType: "application/json" },
          });

          const blockReason = response.promptFeedback?.blockReason;
          const finishReason = response.candidates?.[0]?.finishReason;
          if (blockReason || finishReason === "SAFETY") {
            return NextResponse.json(
              {
                feedback:
                  "Ответ не засчитан: сработал фильтр безопасности или обнаружена ненормативная лексика. На реальном собеседовании это сразу отказ — попробуй ответить по делу и в деловом тоне.",
                scoreHint: 0,
                nextQuestion: shouldFinishNow
                  ? "Интервью завершено. На реальном собеседовании важно сохранять корректный и предметный стиль общения."
                  : "Давай вернёмся к вопросу: опиши свой опыт или подход по сути, без грубости.",
                isFinished: shouldFinishNow,
                checklist: shouldFinishNow
                  ? [
                      "Держать деловой стиль общения и давать аргументированные ответы по сути",
                    ]
                  : [],
                meta: {
                  model,
                  durationMs: Date.now() - startedAt,
                  attempts: totalAttempts,
                  fallbackUsed: model !== MODELS[0],
                },
              },
              { status: 200, headers }
            );
          }

          const text = response.text?.trim() ?? "";
          if (text) {
            rawText = text;
            usedModel = model;
            break;
          }
        } catch (err) {
          lastError = err;
          if (isRetryableError(err) && attempt === 0) {
            await sleep(600);
            continue;
          }
          break;
        }
      }
      if (usedModel) break;
    }

    if (!usedModel || !rawText) {
      throw lastError ?? new Error("Все модели Gemini временно недоступны.");
    }

    const cleanedJson = rawText
      .replace(/^```(?:json)?\s*/i, "")
      .replace(/\s*```$/i, "")
      .trim();

    let jsonData: unknown;
    try {
      jsonData = JSON.parse(cleanedJson);
    } catch {
      return NextResponse.json(
        { error: "Модель вернула невалидный JSON при генерации вопроса." },
        { status: 502, headers }
      );
    }

    const rawObj =
      jsonData && typeof jsonData === "object"
        ? (jsonData as Record<string, unknown>)
        : {};

    const parsedScore = Number(
      String(rawObj.scoreHint ?? 0).replace(/[^\d.]/g, "")
    );
    const normalizedScore =
      candidateTurns === 0
        ? 0
        : Number.isFinite(parsedScore)
          ? Math.max(0, Math.min(100, Math.round(parsedScore)))
          : 0;

    const normalizedPayload = {
      feedback:
        typeof rawObj.feedback === "string" ? rawObj.feedback.trim() : "",
      scoreHint: normalizedScore,
      nextQuestion:
        typeof rawObj.nextQuestion === "string" && rawObj.nextQuestion.trim()
          ? rawObj.nextQuestion.trim()
          : shouldFinishNow
            ? "Спасибо за интервью! Разбор и итоговый чек-лист готовы ниже."
            : "Расскажи, как ты применял свои текущие навыки на учебных или личных проектах?",
      isFinished: shouldFinishNow,
      checklist: shouldFinishNow ? toStringArray(rawObj.checklist) : [],
    };

    const validated = interviewOutputSchema.safeParse(normalizedPayload);
    if (!validated.success) {
      console.error(
        "interview schema validation failed:",
        validated.error.flatten()
      );
      return NextResponse.json(
        {
          error: "Ответ интервьюера не прошёл валидацию схемы.",
          issues: validated.error.flatten().fieldErrors,
        },
        { status: 502, headers }
      );
    }

    return NextResponse.json(
      {
        ...validated.data,
        meta: {
          model: usedModel,
          durationMs: Date.now() - startedAt,
          attempts: totalAttempts,
          fallbackUsed: usedModel !== MODELS[0],
        },
      },
      { status: 200, headers }
    );
  } catch (error) {
    const formatted = formatInterviewError(error);
    return NextResponse.json(
      { error: formatted.message },
      { status: formatted.status, headers }
    );
  }
}