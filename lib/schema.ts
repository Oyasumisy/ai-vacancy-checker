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