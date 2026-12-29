export type Verdict = "apply" | "maybe" | "skip" | "risk";
export type LetterLanguage = "auto" | "ru" | "uk" | "en";
export type LetterFormat = "short" | "full";
export type ApplicationStatus =
  | "draft"
  | "applied"
  | "screening"
  | "interview"
  | "offer"
  | "rejected";

export interface UserProfile {
  fullName?: string; // Имя для подписи в сопроводительном письме
  skills: string;
  experience: string;
  preferences: string; // Например: "только удалёнка, минимум созвонов"
}

export interface ProfilePreset {
  id: string;
  name: string; // Например: "Manual QA", "Frontend", "Support"
  profile: UserProfile;
  updatedAt: string; // ISO-дата
}

export interface LetterSettings {
  language: LetterLanguage;
  format: LetterFormat;
}

export interface AnalysisMeta {
  model: string;
  durationMs: number;
  attempts?: number;
  fallbackUsed?: boolean;
}

export type TelemetryEndpoint = "analyze" | "interview" | "letter";

export interface TelemetryEvent {
  id: string;
  timestamp: string; // ISO-дата
  endpoint: TelemetryEndpoint;
  model: string;
  durationMs: number;
  ok: boolean;
  attempts?: number;
  fallbackUsed?: boolean;
  errorCode?: string; // "503", "429", "SAFETY", "TIMEOUT" и т.д.
}

export interface AnalysisResult {
  roleTitle: string;
  companyName: string;
  verdict: Verdict;
  fitScore?: number; // от 0 до 100 (новый формат /api/analyze)
  matchPercent: number; // от 0 до 100 (совместимость со старыми записями)
  summary: string;
  strengths: string[]; // Что совпадает с профилем
  gaps: string[]; // Пробелы и подводные камни
  questionsForHr?: string[]; // 2–3 вопроса к рекрутеру/тимлиду
  coverLetter: string; // Черновик сопроводительного письма
  meta?: AnalysisMeta;
  redFlags?: string[]; // Красные флаги вакансии
}

export interface InterviewSummary {
  averageScore: number; // 0–100
  answersCount: number;
  finishedAt: string; // ISO-дата
  checklist?: string[]; // что осталось подтянуть по итогам диалога
}

export interface HistoryItem {
  id: string;
  createdAt: string;
  vacancyPreview: string;
  result: AnalysisResult;
  status?: ApplicationStatus;
  notes?: string;
  lastInterview?: InterviewSummary;
}

export interface InterviewMessage {
  role: "interviewer" | "candidate";
  content: string;
  feedback?: string;
  scoreHint?: number; // 0–100
}

export interface InterviewTurnResponse {
  feedback: string;
  scoreHint: number;
  nextQuestion: string;
  isFinished: boolean;
  checklist?: string[];
  meta?: AnalysisMeta;
}

export interface ProfileParseResponse {
  profile: {
    fullName: string;
    skills: string;
    experience: string;
    preferences: string;
  };
  suggestedPresetName: string;
  warnings: string[];
  meta?: AnalysisMeta;
}