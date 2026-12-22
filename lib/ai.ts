import { GoogleGenAI } from "@google/genai";
import { analysisResultSchema } from "@/lib/schema";
import type {
  AnalysisResult,
  LetterSettings,
  UserProfile,
} from "@/types/vacancy";

const MODELS = [
  "gemini-3.5-flash-lite",
  "gemini-3.8-flash",
  "gemini-4-hydrogen",
];

const LANGUAGE_INSTRUCTIONS = {
  auto: "СТРОГО на том же языке, на котором написан основной текст вакансии.",
  ru: "СТРОГО на русском языке.",
  uk: "СТРОГО на украинском языке.",
  en: "СТРОГО на английском языке.",
} as const;

const FORMAT_INSTRUCTIONS = {
  short:
    "Короткое сообщение для Telegram/LinkedIn: максимум 3–4 живых предложения, без официальных шапок и воды.",
  full: "Полноценное сопроводительное письмо для отклика: 2–3 коротких абзаца, конкретно про совпадение навыков, без шаблонных фраз.",
} as const;

export async function analyzeVacancy(
  vacancyText: string,
  profile: UserProfile,
  letterSettings: LetterSettings = { language: "auto", format: "full" }
): Promise<AnalysisResult> {
  const apiKey = process.env.GEMINI_API_KEY;
  if (!apiKey) {
    throw new Error(
      "Не найден GEMINI_API_KEY в переменных окружения (.env.local)."
    );
  }

  const ai = new GoogleGenAI({ apiKey });

  const prompt = `
Ты — строгий и честный карьерный аналитик для IT-кандидатов.
Проанализируй текст вакансии и сравни его с профилем и фильтрами кандидата.

ПРОФИЛЬ КАНДИДАТА:
- Навыки: ${profile.skills}
- Опыт: ${profile.experience || "Не указан (ориентируйся как на начинающего/джуна)"}
- Фильтры и ограничения: ${profile.preferences || "Не указаны"}

ТЕКСТ ВАКАНСИИ:
"""
${vacancyText}
"""

ЗАДАЧА:
1. Определи название роли (roleTitle) и компании (companyName, если не указана — "Не указана").
2. Выставь verdict строго одним из значений:
   - "apply" — стоит откликаться (хорошее совпадение и нет критичных красных флагов).
   - "risk" — можно рискнуть (есть пробелы или неясности, но шанс есть).
   - "skip" — лучше пропустить (критическое несоответствие стеку, опыту или фильтрам кандидата).
3. Посчитай matchPercent (целое число от 0 до 100).
4. Напиши краткий итог summary (1–2 предложения на русском).
5. В strengths перечисли, что реально совпадает с профилем (на русском).
6. В gaps перечисли пробелы и подводные камни: скрытый разговорный английский, несоответствие формата, переработки, частые созвоны, завышенные требования (на русском).
7. В questionsForHr напиши 2–3 конкретных вопроса к HR или тимлиду на русском, которые помогут проверить красные флаги и реальные условия именно этой вакансии (например, частоту созвонов, формат онбординга, стек).
8. В coverLetter напиши готовый черновик сопроводительного письма:
   - Язык: ${LANGUAGE_INSTRUCTIONS[letterSettings.language]}
   - Формат: ${FORMAT_INSTRUCTIONS[letterSettings.format]}

Верни строго валидный JSON-объект со следующими ключами:
{
  "roleTitle": string,
  "companyName": string,
  "verdict": "apply" | "risk" | "skip",
  "matchPercent": number,
  "summary": string,
  "strengths": string[],
  "gaps": string[],
  "questionsForHr": string[],
  "coverLetter": string
}
`.trim();

  const startedAt = Date.now();
  let rawText: string | undefined;
  let usedModel = "";
  let lastError: unknown;

  for (const model of MODELS) {
    try {
      const response = await ai.models.generateContent({
        model,
        contents: prompt,
        config: {
          responseMimeType: "application/json",
        },
      });

      if (response.text) {
        rawText = response.text;
        usedModel = model;
        console.log(`AI response received from model: ${model}`);
        break;
      }
    } catch (err) {
      console.warn(`Model ${model} failed, trying next...`, err);
      lastError = err;
    }
  }

  if (!rawText) {
    throw lastError instanceof Error
      ? lastError
      : new Error(
          "Все модели Gemini временно недоступны или вернули пустой ответ."
        );
  }

  let parsedJson: unknown;
  try {
    parsedJson = JSON.parse(rawText);
  } catch {
    throw new Error("Не удалось распарсить JSON от модели.");
  }

  const validated = analysisResultSchema.safeParse(parsedJson);
  if (!validated.success) {
    console.error("Zod validation error:", validated.error.flatten());
    throw new Error("Ответ ИИ не прошёл проверку структуры данных.");
  }

  return {
    ...validated.data,
    meta: {
      model: usedModel,
      durationMs: Date.now() - startedAt,
    },
  };
}