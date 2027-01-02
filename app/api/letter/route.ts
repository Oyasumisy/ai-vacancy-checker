import { NextResponse } from "next/server";
import { z } from "zod";
import { guardApiRequest, handleOptions } from "@/lib/apiSecurity";
import {
  callGeminiJson,
  formatGeminiError,
  parseGeminiJsonObject,
} from "@/lib/gemini";
import { letterRequestSchema } from "@/lib/schema";

const letterOutputSchema = z.object({
  coverLetter: z.string().min(1),
});

const LANGUAGE_INSTRUCTIONS = {
  auto: "определи автоматически по языку позиции и профиля (если всё на русском — пиши на русском, на украинском — на украинском, на английском — на английском)",
  ru: "пиши строго на русском языке",
  uk: "пиши строго українською мовою",
  en: "write strictly in English",
} as const;

const TONE_INSTRUCTIONS = {
  professional:
    "деловой, спокойный и уверенный, без канцеляризмов и шаблонных восторгов",
  friendly: "живой, открытый и прямой, но уважительный",
  concise: "максимально лаконичный и предметный, сразу к сути",
} as const;

export async function OPTIONS(req: Request) {
  return handleOptions(req);
}

export async function POST(req: Request) {
  const guard = guardApiRequest(req, {
    bucket: "letter",
    limit: 20,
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

    const parsed = letterRequestSchema.safeParse(body);
    if (!parsed.success) {
      return NextResponse.json(
        {
          error:
            parsed.error.issues[0]?.message ?? "Некорректные данные запроса.",
        },
        { status: 400, headers }
      );
    }

    const {
      roleTitle,
      companyName,
      strengths,
      gaps,
      profile,
      letterSettings,
      tone,
    } = parsed.data;

    const fullName = profile.fullName.trim();
    const nameInstruction = fullName
      ? `Обязательно подпиши письмо именем «${fullName}». ЗАПРЕЩЕНО оставлять плейсхолдеры вроде [Ваше имя], [Ваше Ім'я], [Your Name].`
      : "Имя кандидата не указано: НЕ используй квадратные скобки и плейсхолдеры вроде [Ваше имя], [Ваше Ім'я], [Your Name] — заверши письмо естественно без имени.";

    const formatInstruction =
      letterSettings.format === "short"
        ? "короткое (3–5 предложений, удобно для Djinni / Telegram / LinkedIn)"
        : "полное сопроводительное письмо (2–3 коротких абзаца)";

    const prompt = [
      `Напиши сопроводительное письмо от имени кандидата на позицию «${roleTitle}» в компанию «${companyName}».`,
      `Язык: ${LANGUAGE_INSTRUCTIONS[letterSettings.language]}.`,
      `Формат: ${formatInstruction}.`,
      `Тон: ${TONE_INSTRUCTIONS[tone]}.`,
      nameInstruction,
      "Не выдумывай несуществующий коммерческий опыт. Опирайся только на реальные сильные стороны из профиля, а пробелы подавай честно через готовность быстро разобраться.",
      "",
      "Профиль кандидата:",
      `- Имя: ${fullName || "не указано"}`,
      `- Навыки: ${profile.skills}`,
      `- Опыт: ${profile.experience || "не указан"}`,
      `- Пожелания: ${profile.preferences || "не указаны"}`,
      "",
      `Сильные совпадения: ${strengths.join("; ") || "не выделены"}`,
      `Пробелы, которые нужно не замалчивать, но смягчить мотивацией: ${gaps.join("; ") || "нет"}`,
      "",
      'Верни СТРОГО валидный JSON без markdown-обёртки: { "coverLetter": string }',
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
            "Запрос заблокирован фильтром безопасности Gemini. Попробуй изменить параметры и повторить.",
          code: "SAFETY",
        },
        { status: 422, headers }
      );
    }

    const parsedJson = parseGeminiJsonObject(gemini.text);
    if (!parsedJson.ok) {
      return NextResponse.json(
        { error: "Модель вернула невалидный JSON при генерации письма." },
        { status: 502, headers }
      );
    }

    const rawObj = parsedJson.data;
    const validated = letterOutputSchema.safeParse({
      coverLetter:
        typeof rawObj.coverLetter === "string" ? rawObj.coverLetter.trim() : "",
    });

    if (!validated.success) {
      return NextResponse.json(
        { error: "Не удалось сформировать текст письма." },
        { status: 502, headers }
      );
    }

    return NextResponse.json(
      {
        coverLetter: validated.data.coverLetter,
        meta: gemini.meta,
      },
      { status: 200, headers }
    );
  } catch (error) {
    const formatted = formatGeminiError(
      error,
      "Ошибка генерации сопроводительного письма."
    );
    return NextResponse.json(
      { error: formatted.message },
      { status: formatted.status, headers }
    );
  }
}