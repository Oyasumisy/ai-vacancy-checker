import { z } from "zod";

export const profileSchema = z.object({
  fullName: z.string().optional().default(""),
  skills: z.string().trim().min(2, "Укажи хотя бы пару навыков."),
  experience: z.string().optional().default(""),
  preferences: z.string().optional().default(""),
});

export const letterSettingsSchema = z.object({
  language: z.enum(["auto", "ru", "uk", "en"]).default("auto"),
  format: z.enum(["short", "full"]).default("full"),
});

export const analysisResultSchema = z.object({
  roleTitle: z.string().min(1),
  companyName: z.string().min(1),
  verdict: z.enum(["apply", "maybe", "risk", "skip"]),
  fitScore: z.number().min(0).max(100),
  matchPercent: z.number().min(0).max(100),
  summary: z.string().default(""),
  strengths: z.array(z.string()).default([]),
  gaps: z.array(z.string()).default([]),
  redFlags: z.array(z.string()).default([]),
  questionsForHr: z.array(z.string()).default([]),
  coverLetter: z.string(),
});

export const analyzeRequestSchema = z.object({
  vacancyText: z
    .string()
    .trim()
    .min(20, "Текст вакансии слишком короткий (минимум 20 символов)."),
  profile: profileSchema,
  letterSettings: letterSettingsSchema.optional(),
  letterLanguage: z.enum(["auto", "ru", "uk", "en"]).optional(),
  letterFormat: z.enum(["short", "full"]).optional(),
});

export const letterRequestSchema = z.object({
  roleTitle: z.string().min(1),
  companyName: z.string().min(1),
  strengths: z.array(z.string()).default([]),
  gaps: z.array(z.string()).default([]),
  profile: profileSchema,
  letterSettings: letterSettingsSchema.default({
    language: "auto",
    format: "full",
  }),
  tone: z.enum(["professional", "friendly", "concise"]).default("professional"),
});

export const interviewRequestSchema = z.object({
  roleTitle: z.string().min(1),
  companyName: z.string().min(1),
  gaps: z.array(z.string()).default([]),
  questionsForHr: z.array(z.string()).default([]),
  profile: z.object({
    fullName: z.string().optional().default(""),
    skills: z.string().min(1),
    experience: z.string().optional().default(""),
    preferences: z.string().optional().default(""),
  }),
  messages: z
    .array(
      z.object({
        role: z.enum(["interviewer", "candidate"]),
        content: z.string().min(1),
      })
    )
    .default([]),
});

export const interviewResponseSchema = z.object({
  feedback: z.string().min(1),
  scoreHint: z.number().min(0).max(100),
  nextQuestion: z.string().min(1),
  isFinished: z.boolean().default(false),
  checklist: z.array(z.string()).default([]),
});

export const PROFILE_PARSE_MAX_PDF_BYTES = 3 * 1024 * 1024; // 3 MiB -> ~4.19 MB в base64
export const PROFILE_PARSE_MAX_PDF_BASE64_CHARS = 4_250_000;
export const PROFILE_PARSE_MAX_TEXT_CHARS = 40_000;

export const profileParseRequestSchema = z.discriminatedUnion("mode", [
  z.object({
    mode: z.literal("text"),
    text: z
      .string({ error: "Вставь текст резюме." })
      .trim()
      .min(30, "Текст резюме слишком короткий (минимум 30 символов).")
      .max(
        PROFILE_PARSE_MAX_TEXT_CHARS,
        `Текст резюме слишком длинный (максимум ${PROFILE_PARSE_MAX_TEXT_CHARS} символов).`
      ),
    sourceUrl: z.string().trim().max(500).optional(),
  }),
  z.object({
    mode: z.literal("pdf"),
    fileName: z.string().trim().max(200).optional(),
    mimeType: z.literal("application/pdf", {
      error: "Поддерживаются только файлы в формате PDF.",
    }),
    dataBase64: z
      .string({ error: "Не переданы данные PDF-файла." })
      .min(1, "PDF-файл пустой.")
      .max(
        PROFILE_PARSE_MAX_PDF_BASE64_CHARS,
        "PDF-файл слишком большой (максимум 3 МБ)."
      ),
  }),
]);

export const parsedProfileResultSchema = z.object({
  fullName: z.string().max(120),
  skills: z.string().max(1200),
  experience: z.string().max(600),
  preferences: z.string().max(400),
  suggestedPresetName: z.string().max(80),
  warnings: z.array(z.string().max(200)).max(5),
});