import { NextResponse } from "next/server";
import { GoogleGenAI } from "@google/genai";
import { guardApiRequest, handleOptions } from "@/lib/apiSecurity";
import { analyzeRequestSchema, analysisResultSchema } from "@/lib/schema";

const MODEL_FALLBACK_CHAIN = [
  "gemini-3.5-flash-lite",
  "gemini-3.8-flash",
  "gemini-4-hydrogen",
] as const;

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

function formatError(err: unknown): { message: string; status: number } {
  const raw = err instanceof Error ? err.message : String(err ?? "");
  if (
    raw.includes("503") ||
    raw.includes("UNAVAILABLE") ||
    raw.includes("high demand") ||
    raw.includes("overloaded")
  ) {
    return {
      message:
        "Модели Gemini сейчас перегружены (503). Подожди пару секунд и попробуй снова.",
      status: 503,
    };
  }
  if (raw.includes("429") || raw.includes("RESOURCE_EXHAUSTED")) {
    return {
      message: "Превышен лимит запросов к Gemini (429). Повтори попытку позже.",
      status: 429,
    };
  }
  return {
    message: raw || "Ошибка анализа вакансии.",
    status: 500,
  };
}

function normalizeVerdict(value: unknown): "apply" | "maybe" | "risk" | "skip" {
  if (typeof value !== "string") return "maybe";
  const v = value.trim().toLowerCase();
  if (v === "apply" || v.includes("отклик") || v.includes("відгук")) {
    return "apply";
  }
  if (v === "skip" || v.includes("пропуст")) {
    return "skip";
  }
  if (v === "risk" || v.includes("риск") || v.includes("ризик")) {
    return "risk";
  }
  return "maybe";
}

function toStringArray(val: unknown): string[] {
  if (!Array.isArray(val)) return [];
  return val.map((v) => String(v).trim()).filter(Boolean);
}

export async function OPTIONS(req: Request) {
  return handleOptions(req);
}

export async function POST(req: Request) {
  const guard = guardApiRequest(req, {
    bucket: "analyze",
    limit: 15,
    windowMs: 60_000,
  });
  if (!guard.ok) return guard.response;
  const headers = guard.headers;

  const startedAt = Date.now();

  try {
    const apiKey = process.env.GEMINI_API_KEY;
    if (!apiKey) {
      return NextResponse.json(
        { error: "Не задан GEMINI_API_KEY в окружении сервера." },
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

    const parsed = analyzeRequestSchema.safeParse(body);
    if (!parsed.success) {
      return NextResponse.json(
        {
          error:
            parsed.error.issues[0]?.message ?? "Некорректные данные запроса.",
        },
        { status: 400, headers }
      );
    }

    const { profile, vacancyText } = parsed.data;
    const letterLanguage =
      parsed.data.letterSettings?.language ??
      parsed.data.letterLanguage ??
      "auto";
    const letterFormat =
      parsed.data.letterSettings?.format ??
      parsed.data.letterFormat ??
      "full";

    const fullName = profile.fullName.trim();
    const nameInstruction = fullName
      ? `Имя кандидата для подписи в письме: «${fullName}». Обязательно используй его и НЕ оставляй плейсхолдеры вроде [Ваше имя], [Ваше Ім'я], [Your Name].`
      : "Имя кандидата не указано: НЕ используй квадратные скобки и плейсхолдеры вроде [Ваше имя], [Ваше Ім'я], [Your Name] — заверши письмо естественно без имени.";

    const ai = new GoogleGenAI({ apiKey });

    const prompt = [
      "Ты карьерный аналитик и технический рекрутер. Проанализируй вакансию строго под профиль кандидата.",
      "Верни ТОЛЬКО валидный JSON без markdown-обёртки со следующими полями:",
      "- roleTitle (string): название роли",
      "- companyName (string): название компании",
      '- verdict ("apply" | "maybe" | "risk" | "skip"): apply — хорошее совпадение, maybe — стоит уточнить детали, risk — есть заметные риски или сильные пробелы, skip — явное несовпадение',
      "- fitScore (number 0..100): честная оценка совпадения без завышения",
      "- summary (string): 1–2 коротких предложения с главным выводом",
      "- strengths (string[]): сильные совпадения с профилем",
      "- gaps (string[]): чего не хватает по навыкам/опыту",
      "- redFlags (string[]): конкретные красные флаги в тексте вакансии (например: неоплачиваемое тестовое, размытые обязанности, переработки, штрафные санкции, завышенные требования для джуниора). Если их нет — верни пустой массив []",
      "- questionsForHr (string[]): 3–4 точных вопроса к рекрутеру/тимлиду",
      "- coverLetter (string): готовое сопроводительное письмо",
      "",
      `Язык разбора и сопроводительного письма: ${letterLanguage === "auto" ? "определи по языку вакансии" : letterLanguage}.`,
      `Формат письма: ${letterFormat === "short" ? "короткое (3–5 предложений)" : "полное сопроводительное письмо"}.`,
      nameInstruction,
      "",
      "Профиль кандидата:",
      `- Имя: ${fullName || "не указано"}`,
      `- Навыки: ${profile.skills || "не указаны"}`,
      `- Опыт: ${profile.experience || "не указан"}`,
      `- Предпочтения: ${profile.preferences || "не указаны"}`,
      "",
      `Текст вакансии:\n${vacancyText}`,
    ].join("\n");

    let usedModel: string | null = null;
    let rawText = "";
    let lastError: unknown = null;
    let totalAttempts = 0;

    for (const model of MODEL_FALLBACK_CHAIN) {
      for (let attempt = 0; attempt < 2; attempt++) {
        totalAttempts += 1;
        try {
          const response = await ai.models.generateContent({
            model,
            contents: prompt,
            config: {
              responseMimeType: "application/json",
            },
          });

          const blockReason = response.promptFeedback?.blockReason;
          const finishReason = response.candidates?.[0]?.finishReason;
          if (blockReason || finishReason === "SAFETY") {
            return NextResponse.json(
              {
                error:
                  "Запрос заблокирован фильтром безопасности Gemini. Проверь текст вакансии и попробуй снова.",
                code: "SAFETY",
              },
              { status: 422, headers }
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
        { error: "Модель вернула невалидный JSON при анализе вакансии." },
        { status: 502, headers }
      );
    }

    const rawObj =
      jsonData && typeof jsonData === "object"
        ? (jsonData as Record<string, unknown>)
        : {};

    const parsedScore = Number(
      String(rawObj.fitScore ?? rawObj.matchPercent ?? 0).replace(/[^\d.]/g, "")
    );
    const normalizedScore = Number.isFinite(parsedScore)
      ? Math.max(0, Math.min(100, Math.round(parsedScore)))
      : 0;

    const normalizedPayload = {
      roleTitle:
        typeof rawObj.roleTitle === "string" && rawObj.roleTitle.trim()
          ? rawObj.roleTitle.trim()
          : "Не указана",
      companyName:
        typeof rawObj.companyName === "string" && rawObj.companyName.trim()
          ? rawObj.companyName.trim()
          : "Не указана",
      verdict: normalizeVerdict(rawObj.verdict),
      fitScore: normalizedScore,
      matchPercent: normalizedScore,
      summary: typeof rawObj.summary === "string" ? rawObj.summary.trim() : "",
      strengths: toStringArray(rawObj.strengths),
      gaps: toStringArray(rawObj.gaps),
      redFlags: toStringArray(rawObj.redFlags),
      questionsForHr: toStringArray(rawObj.questionsForHr),
      coverLetter:
        typeof rawObj.coverLetter === "string" ? rawObj.coverLetter.trim() : "",
    };

    const validated = analysisResultSchema.safeParse(normalizedPayload);
    if (!validated.success) {
      console.error(
        "analyze schema validation failed:",
        validated.error.flatten()
      );
      return NextResponse.json(
        {
          error: "Ответ анализатора не прошёл валидацию схемы.",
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
          fallbackUsed: usedModel !== MODEL_FALLBACK_CHAIN[0],
        },
      },
      { status: 200, headers }
    );
  } catch (error) {
    const formatted = formatError(error);
    return NextResponse.json(
      { error: formatted.message },
      { status: formatted.status, headers }
    );
  }
}