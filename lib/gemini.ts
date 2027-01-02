import { GoogleGenAI } from "@google/genai";

export const GEMINI_MODEL_FALLBACK_CHAIN = [
  "gemini-3.5-flash-lite",
  "gemini-3.8-flash",
  "gemini-4-hydrogen",
] as const;

export type GeminiPart =
  | { text: string }
  | { inlineData: { mimeType: "application/pdf"; data: string } };

export type GeminiContents =
  | string
  | Array<{ role: "user"; parts: GeminiPart[] }>;

export interface GeminiMeta {
  model: string;
  durationMs: number;
  attempts: number;
  fallbackUsed: boolean;
}

export type GeminiCallResult =
  | { ok: true; text: string; meta: GeminiMeta }
  | { ok: false; reason: "safety"; meta: GeminiMeta };

export interface GeminiErrorMessages {
  overloadedMessage?: string;
  rateLimitMessage?: string;
}

const DEFAULT_OVERLOADED_MESSAGE =
  "Модели Gemini сейчас перегружены (503). Подожди пару секунд и попробуй снова.";
const DEFAULT_RATE_LIMIT_MESSAGE =
  "Превышен лимит запросов к Gemini (429). Повтори попытку позже.";

const sleep = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms));

export function isRetryableGeminiError(err: unknown): boolean {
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

export function formatGeminiError(
  err: unknown,
  fallbackMessage: string,
  messages: GeminiErrorMessages = {}
): { message: string; status: number } {
  const raw = err instanceof Error ? err.message : String(err ?? "");
  if (
    raw.includes("503") ||
    raw.includes("UNAVAILABLE") ||
    raw.includes("high demand") ||
    raw.includes("overloaded")
  ) {
    return {
      message: messages.overloadedMessage ?? DEFAULT_OVERLOADED_MESSAGE,
      status: 503,
    };
  }
  if (raw.includes("429") || raw.includes("RESOURCE_EXHAUSTED")) {
    return {
      message: messages.rateLimitMessage ?? DEFAULT_RATE_LIMIT_MESSAGE,
      status: 429,
    };
  }
  return {
    message: raw || fallbackMessage,
    status: 500,
  };
}

export async function callGeminiJson(params: {
  apiKey: string;
  contents: GeminiContents;
  startedAt?: number;
}): Promise<GeminiCallResult> {
  const startedAt = params.startedAt ?? Date.now();
  const ai = new GoogleGenAI({ apiKey: params.apiKey });

  let lastError: unknown = null;
  let totalAttempts = 0;

  for (const model of GEMINI_MODEL_FALLBACK_CHAIN) {
    for (let attempt = 0; attempt < 2; attempt++) {
      totalAttempts += 1;
      try {
        const response = await ai.models.generateContent({
          model,
          contents: params.contents,
          config: {
            responseMimeType: "application/json",
          },
        });

        const meta: GeminiMeta = {
          model,
          durationMs: Date.now() - startedAt,
          attempts: totalAttempts,
          fallbackUsed: model !== GEMINI_MODEL_FALLBACK_CHAIN[0],
        };

        const blockReason = response.promptFeedback?.blockReason;
        const finishReason = response.candidates?.[0]?.finishReason;
        if (blockReason || finishReason === "SAFETY") {
          return { ok: false, reason: "safety", meta };
        }

        const text = response.text?.trim() ?? "";
        if (text) {
          return { ok: true, text, meta };
        }
      } catch (err) {
        lastError = err;
        if (isRetryableGeminiError(err) && attempt === 0) {
          await sleep(600);
          continue;
        }
        break;
      }
    }
  }

  throw lastError ?? new Error("Все модели Gemini временно недоступны.");
}

export function parseGeminiJsonObject(
  rawText: string
): { ok: true; data: Record<string, unknown> } | { ok: false } {
  const cleaned = rawText
    .trim()
    .replace(/^```(?:json)?\s*/i, "")
    .replace(/\s*```$/i, "")
    .trim();

  try {
    const parsed: unknown = JSON.parse(cleaned);
    const data =
      parsed && typeof parsed === "object" && !Array.isArray(parsed)
        ? (parsed as Record<string, unknown>)
        : {};
    return { ok: true, data };
  } catch {
    return { ok: false };
  }
}

export function clampScore(value: unknown): number {
  if (typeof value === "number") {
    return Number.isFinite(value)
      ? Math.max(0, Math.min(100, Math.round(value)))
      : 0;
  }
  if (typeof value !== "string") return 0;

  const match = value.match(/-?\d+(?:\.\d+)?/);
  if (!match) return 0;

  const num = Number(match[0]);
  return Number.isFinite(num)
    ? Math.max(0, Math.min(100, Math.round(num)))
    : 0;
}