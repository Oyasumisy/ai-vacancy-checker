import { NextResponse } from "next/server";
import { guardApiRequest, handleOptions } from "@/lib/apiSecurity";
import {
  callGeminiJson,
  clampScore,
  formatGeminiError,
  parseGeminiJsonObject,
} from "@/lib/gemini";
import { analyzeRequestSchema, analysisResultSchema } from "@/lib/schema";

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

    const gemini = await callGeminiJson({
      apiKey,
      contents: prompt,
      startedAt,
    });

    if (!gemini.ok) {
      return NextResponse.json(
        {
          error:
            "Запрос заблокирован фильтром безопасности Gemini. Проверь текст вакансии и попробуй снова.",
          code: "SAFETY",
        },
        { status: 422, headers }
      );
    }

    const parsedJson = parseGeminiJsonObject(gemini.text);
    if (!parsedJson.ok) {
      return NextResponse.json(
        { error: "Модель вернула невалидный JSON при анализе вакансии." },
        { status: 502, headers }
      );
    }

    const rawObj = parsedJson.data;
    const normalizedScore = clampScore(
      rawObj.fitScore ?? rawObj.matchPercent ?? 0
    );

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
        meta: gemini.meta,
      },
      { status: 200, headers }
    );
  } catch (error) {
    const formatted = formatGeminiError(error, "Ошибка анализа вакансии.");
    return NextResponse.json(
      { error: formatted.message },
      { status: formatted.status, headers }
    );
  }
}