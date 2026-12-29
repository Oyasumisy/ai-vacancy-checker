"use client";

import { Suspense, useEffect, useRef, useState } from "react";
import Link from "next/link";
import { useParams } from "next/navigation";
import {
  ArrowLeft,
  Loader2,
  MessageSquare,
  RotateCcw,
  Send,
} from "lucide-react";
import {
  loadCloudHistory,
  loadCloudProfileState,
  updateCloudHistoryMeta,
} from "@/lib/cloudStorage";
import {
  loadHistory,
  loadProfile,
  recordTelemetry,
  updateHistoryItemMeta,
} from "@/lib/storage";
import { useAuthMode } from "@/lib/useAuthMode";
import type {
  HistoryItem,
  InterviewMessage,
  InterviewSummary,
  InterviewTurnResponse,
  UserProfile,
} from "@/types/vacancy";

const EMPTY_PROFILE: UserProfile = {
  fullName: "",
  skills: "",
  experience: "",
  preferences: "",
};

const MAX_ANSWERS = 5;
const REQUEST_TIMEOUT_MS = 25_000;

function InterviewPageContent() {
  const params = useParams<{ id: string }>();
  const id = params?.id;
  const { userId, authReady, isCloud } = useAuthMode();

  const [item, setItem] = useState<HistoryItem | null>(null);
  const [isHydrating, setIsHydrating] = useState(true);
  const [notFound, setNotFound] = useState(false);
  const [profile, setProfile] = useState<UserProfile>(EMPTY_PROFILE);
  const [messages, setMessages] = useState<InterviewMessage[]>([]);
  const [latestFeedback, setLatestFeedback] = useState<string | null>(null);
  const [scoreHint, setScoreHint] = useState<number | null>(null);
  const [isFinished, setIsFinished] = useState(false);
  const [checklist, setChecklist] = useState<string[] | null>(null);
  const [answer, setAnswer] = useState("");
  const [isLoading, setIsLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const startedForKey = useRef<string | null>(null);
  const activeControllerRef = useRef<AbortController | null>(null);
  const activeUserIdRef = useRef<string | null>(null);

  useEffect(() => {
    activeUserIdRef.current = userId;
  }, [userId]);

  async function requestTurn(
    targetItem: HistoryItem,
    targetProfile: UserProfile,
    conversation: InterviewMessage[],
    saveToCloud: boolean,
    targetUserId: string | null
  ) {
    if (activeControllerRef.current) {
      activeControllerRef.current.abort();
    }

    const controller = new AbortController();
    activeControllerRef.current = controller;
    let didTimeout = false;
    const reqStart = Date.now();
    let httpStatus: number | null = null;

    const timeoutId = setTimeout(() => {
      didTimeout = true;
      controller.abort();
    }, REQUEST_TIMEOUT_MS);

    setIsLoading(true);
    setError(null);

    try {
      const res = await fetch("/api/interview", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        signal: controller.signal,
        body: JSON.stringify({
          roleTitle: targetItem.result.roleTitle,
          companyName: targetItem.result.companyName,
          gaps: targetItem.result.gaps,
          questionsForHr: targetItem.result.questionsForHr ?? [],
          profile: targetProfile,
          messages: conversation.map(({ role, content }) => ({ role, content })),
        }),
      });

      httpStatus = res.status;

      const rawText = await res.text();
      let data: unknown = null;
      try {
        data = rawText ? JSON.parse(rawText) : null;
      } catch {
        throw new Error(
          `Сервер вернул не JSON (HTTP ${res.status}). Проверь /api/interview и логи сервера.`
        );
      }

      if (!res.ok) {
        const errMsg =
          data &&
          typeof data === "object" &&
          "error" in data &&
          typeof data.error === "string"
            ? data.error
            : `Ошибка сервера (HTTP ${res.status}).`;
        throw new Error(errMsg);
      }

      const turn = data as InterviewTurnResponse;
      if (turn.meta) {
        recordTelemetry({
          endpoint: "interview",
          model: turn.meta.model,
          durationMs: turn.meta.durationMs,
          ok: true,
          attempts: turn.meta.attempts,
          fallbackUsed: turn.meta.fallbackUsed,
        });
      }

      if (conversation.length > 0) {
        setLatestFeedback(turn.feedback);
        setScoreHint(turn.scoreHint);
      }
      setIsFinished(turn.isFinished);

      if (turn.isFinished && conversation.length > 0) {
        const dynamicChecklist = Array.isArray(turn.checklist)
          ? turn.checklist
          : null;
        setChecklist(dynamicChecklist);

        const scores = [
          ...conversation.map((m) => m.scoreHint),
          turn.scoreHint,
        ].filter((score): score is number => typeof score === "number");

        const finalAverage =
          scores.length > 0
            ? Math.round(
                scores.reduce((sum, score) => sum + score, 0) / scores.length
              )
            : 0;

        const answersCount = conversation.filter(
          (m) => m.role === "candidate"
        ).length;

        const summary: InterviewSummary = {
          averageScore: finalAverage,
          answersCount,
          finishedAt: new Date().toISOString(),
          ...(dynamicChecklist ? { checklist: dynamicChecklist } : {}),
        };

        if (saveToCloud) {
          try {
            await updateCloudHistoryMeta(targetItem.id, {
              lastInterview: summary,
            });
            if (activeUserIdRef.current === targetUserId) {
              setItem((prev) =>
                prev && prev.id === targetItem.id
                  ? { ...prev, lastInterview: summary }
                  : prev
              );
            }
          } catch (saveErr) {
            setError(
              saveErr instanceof Error
                ? `Итог интервью готов, но не удалось сохранить в облако: ${saveErr.message}`
                : "Итог интервью готов, но не удалось сохранить в облако."
            );
          }
        } else {
          const updatedHistory = updateHistoryItemMeta(targetItem.id, {
            lastInterview: summary,
          });
          const updatedItem = updatedHistory.find(
            (entry) => entry.id === targetItem.id
          );
          if (updatedItem) {
            setItem(updatedItem);
          }
        }
      }

      setMessages((prev) => [
        ...prev,
        {
          role: "interviewer",
          content: turn.nextQuestion,
          feedback: conversation.length > 0 ? turn.feedback : undefined,
          scoreHint: conversation.length > 0 ? turn.scoreHint : undefined,
        },
      ]);
    } catch (err) {
      if (controller.signal.aborted && !didTimeout) {
        return;
      }

      recordTelemetry({
        endpoint: "interview",
        model: "unknown",
        durationMs: Date.now() - reqStart,
        ok: false,
        errorCode: didTimeout
          ? "TIMEOUT"
          : httpStatus !== null
            ? String(httpStatus)
            : "CLIENT",
      });

      if (conversation.length === 0) {
        startedForKey.current = null;
      }

      if (didTimeout) {
        setError(
          "ИИ отвечает слишком долго (таймаут 25 сек). Попробуй отправить запрос ещё раз."
        );
      } else {
        setError(
          err instanceof Error ? err.message : "Ошибка при обращении к ИИ."
        );
      }
    } finally {
      clearTimeout(timeoutId);
      if (activeControllerRef.current === controller) {
        activeControllerRef.current = null;
        setIsLoading(false);
      }
    }
  }

  useEffect(() => {
    if (!id || !authReady) return;

    let active = true;
    const capturedUserId = userId;
    const capturedIsCloud = isCloud;
    const sessionKey = `${capturedUserId ?? "guest"}:${id}`;

    async function hydrateAndStart() {
      setIsHydrating(true);
      setError(null);

      let found: HistoryItem | null = null;
      let savedProfile: UserProfile = EMPTY_PROFILE;

      try {
        if (capturedIsCloud) {
          const [cloudHistory, cloudProfileState] = await Promise.all([
            loadCloudHistory(),
            loadCloudProfileState(),
          ]);
          found = cloudHistory.find((entry) => entry.id === id) ?? null;
          savedProfile = cloudProfileState.profile ?? EMPTY_PROFILE;
        } else {
          found = loadHistory().find((entry) => entry.id === id) ?? null;
          savedProfile = loadProfile() ?? EMPTY_PROFILE;
        }
      } catch (err) {
        if (!active || activeUserIdRef.current !== capturedUserId) return;
        setIsHydrating(false);
        setError(
          err instanceof Error
            ? `Не удалось загрузить вакансию из облака: ${err.message}`
            : "Не удалось загрузить вакансию из облака."
        );
        return;
      }

      if (!active || activeUserIdRef.current !== capturedUserId) return;
      setIsHydrating(false);

      if (!found) {
        setItem(null);
        setNotFound(true);
        return;
      }

      setNotFound(false);
      setItem(found);
      setProfile(savedProfile);
      setMessages([]);
      setLatestFeedback(null);
      setScoreHint(null);
      setIsFinished(false);
      setChecklist(null);
      setError(null);

      if (startedForKey.current !== sessionKey) {
        startedForKey.current = sessionKey;
        void requestTurn(
          found,
          savedProfile,
          [],
          capturedIsCloud,
          capturedUserId
        );
      }
    }

    void hydrateAndStart();

    return () => {
      active = false;
      activeControllerRef.current?.abort();
      startedForKey.current = null;
    };
  }, [id, authReady, isCloud, userId]);

  async function handleSendAnswer() {
    if (!item || !answer.trim() || isLoading || isFinished) return;

    const nextConversation: InterviewMessage[] = [
      ...messages,
      { role: "candidate", content: answer.trim() },
    ];
    setMessages(nextConversation);
    setAnswer("");
    await requestTurn(item, profile, nextConversation, isCloud, userId);
  }

  function handleRetry() {
    if (!item || isLoading) return;
    if (messages.length === 0) {
      startedForKey.current = `${userId ?? "guest"}:${item.id}`;
    }
    void requestTurn(item, profile, messages, isCloud, userId);
  }

  function handleReset() {
    if (!item) return;
    startedForKey.current = `${userId ?? "guest"}:${item.id}`;
    setMessages([]);
    setLatestFeedback(null);
    setScoreHint(null);
    setIsFinished(false);
    setChecklist(null);
    setError(null);
    void requestTurn(item, profile, [], isCloud, userId);
  }

  const evaluatedScores = messages
    .map((msg) => msg.scoreHint)
    .filter((score): score is number => typeof score === "number");

  const averageScore =
    evaluatedScores.length > 0
      ? Math.round(
          evaluatedScores.reduce((sum, score) => sum + score, 0) /
            evaluatedScores.length
        )
      : null;

  const candidateTurns = messages.filter(
    (msg) => msg.role === "candidate"
  ).length;

  const finalChecklist =
    checklist !== null ? checklist : (item?.result.gaps ?? []);

  if (isHydrating) {
    return (
      <main className="mx-auto max-w-5xl px-4 py-8 text-sm text-zinc-400">
        Загрузка вакансии и профиля...
      </main>
    );
  }

  if (notFound) {
    return (
      <main className="mx-auto max-w-4xl px-4 py-12">
        <div className="rounded-xl border border-zinc-800 bg-zinc-900/60 p-8 text-center">
          <p className="text-base font-semibold text-zinc-100">
            Разбор вакансии не найден
          </p>
          <p className="mt-1 text-sm text-zinc-400">
            Возможно, запись удалили из истории или она принадлежит другому
            аккаунту.
          </p>
          <Link
            href="/tracker"
            className="mt-4 inline-flex items-center gap-1.5 rounded-lg bg-emerald-500 px-4 py-2 text-xs font-semibold text-zinc-950"
          >
            <ArrowLeft className="h-3.5 w-3.5" />
            Вернуться в трекер
          </Link>
        </div>
      </main>
    );
  }

  return (
    <main className="mx-auto max-w-5xl px-4 py-8">
      <div className="mb-6 flex flex-wrap items-center justify-between gap-3">
        <div>
          <Link
            href="/tracker"
            className="mb-2 inline-flex items-center gap-1.5 text-xs text-zinc-400 hover:text-zinc-200"
          >
            <ArrowLeft className="h-3.5 w-3.5" />
            Назад в трекер
          </Link>
          <h1 className="text-xl font-bold text-zinc-100">
            Симулятор собеседования
          </h1>
          {item && (
            <p className="text-sm text-zinc-400">
              {item.result.roleTitle} · {item.result.companyName}
            </p>
          )}
        </div>

        <div className="flex flex-wrap items-center gap-2">
          {!isFinished && (
            <span className="rounded-full border border-zinc-700 bg-zinc-900 px-3 py-1 text-xs font-medium text-zinc-300">
              Ответов: {candidateTurns}/{MAX_ANSWERS}
            </span>
          )}
          {scoreHint !== null && (
            <span className="rounded-full border border-emerald-500/40 bg-emerald-500/10 px-3 py-1 text-xs font-semibold text-emerald-300">
              Оценка ответа: {scoreHint}/100
            </span>
          )}
          <button
            type="button"
            onClick={handleReset}
            className="inline-flex items-center gap-1.5 rounded-lg border border-zinc-700 bg-zinc-900 px-3 py-2 text-xs font-medium text-zinc-200 hover:bg-zinc-800"
          >
            <RotateCcw className="h-3.5 w-3.5" />
            Начать заново
          </button>
        </div>
      </div>

      <div className="grid gap-6 lg:grid-cols-12">
        <aside className="space-y-4 lg:col-span-4">
          {item?.lastInterview && (
            <div className="rounded-xl border border-emerald-500/30 bg-emerald-500/10 p-4">
              <h2 className="text-xs font-semibold uppercase tracking-wide text-emerald-300">
                Последний сохранённый раунд
              </h2>
              <p className="mt-1.5 text-sm font-semibold text-zinc-100">
                {item.lastInterview.averageScore}/100
                <span className="ml-2 text-xs font-normal text-zinc-400">
                  · {item.lastInterview.answersCount} отв. ·{" "}
                  {new Date(item.lastInterview.finishedAt).toLocaleDateString(
                    "ru-RU"
                  )}
                </span>
              </p>
            </div>
          )}

          <div className="rounded-xl border border-zinc-800 bg-zinc-900/60 p-4">
            <h2 className="text-xs font-semibold uppercase tracking-wide text-amber-400">
              Фокус на пробелах
            </h2>
            {item && item.result.gaps.length > 0 ? (
              <ul className="mt-2.5 space-y-1.5 text-xs text-zinc-300">
                {item.result.gaps.map((gap, i) => (
                  <li key={i} className="flex gap-2">
                    <span className="text-amber-400">•</span>
                    <span>{gap}</span>
                  </li>
                ))}
              </ul>
            ) : (
              <p className="mt-2 text-xs text-zinc-500">Пробелы не указаны.</p>
            )}
          </div>

          {latestFeedback && (
            <div className="rounded-xl border border-sky-500/30 bg-sky-500/10 p-4">
              <h2 className="text-xs font-semibold uppercase tracking-wide text-sky-300">
                Последний фидбэк
              </h2>
              <p className="mt-2 text-xs leading-relaxed text-zinc-200">
                {latestFeedback}
              </p>
            </div>
          )}
        </aside>

        <section className="flex min-h-[460px] flex-col rounded-xl border border-zinc-800 bg-zinc-900/60 p-4 lg:col-span-8">
          <div className="flex-1 space-y-3 overflow-y-auto pr-1">
            {messages.length === 0 && isLoading && (
              <div className="flex items-center gap-2 text-sm text-zinc-400">
                <Loader2 className="h-4 w-4 animate-spin text-emerald-400" />
                Интервьюер готовит первый вопрос...
              </div>
            )}

            {messages.map((msg, idx) => (
              <div
                key={idx}
                className={`rounded-xl p-3.5 text-sm leading-relaxed ${
                  msg.role === "interviewer"
                    ? "border border-zinc-800 bg-zinc-950 text-zinc-100"
                    : "ml-8 border border-emerald-500/30 bg-emerald-500/10 text-emerald-100"
                }`}
              >
                <div className="mb-1 flex items-center justify-between gap-2 text-[11px] font-semibold uppercase tracking-wide text-zinc-400">
                  <span className="inline-flex items-center gap-1.5">
                    <MessageSquare className="h-3 w-3" />
                    {msg.role === "interviewer" ? "Интервьюер" : "Ты"}
                  </span>
                  {msg.role === "interviewer" &&
                    typeof msg.scoreHint === "number" && (
                      <span className="text-emerald-400">
                        {msg.scoreHint}/100
                      </span>
                    )}
                </div>
                <p className="whitespace-pre-wrap">{msg.content}</p>
              </div>
            ))}
          </div>

          {error && (
            <div className="mt-3 flex flex-wrap items-center justify-between gap-2 rounded-lg border border-rose-500/40 bg-rose-500/10 px-3 py-2 text-xs text-rose-300">
              <span>{error}</span>
              <button
                type="button"
                onClick={handleRetry}
                disabled={isLoading}
                className="shrink-0 rounded-md border border-rose-500/40 bg-zinc-950 px-2.5 py-1 text-xs font-medium text-rose-200 transition hover:bg-rose-500/20 disabled:opacity-50"
              >
                Повторить
              </button>
            </div>
          )}

          <div className="mt-4 border-t border-zinc-800 pt-3">
            {isFinished ? (
              <div className="space-y-4 rounded-xl border border-emerald-500/30 bg-zinc-950 p-4">
                <div className="flex flex-wrap items-center justify-between gap-3">
                  <div>
                    <p className="text-xs font-semibold uppercase tracking-wide text-emerald-400">
                      Итог сессии (сохранено в трекер)
                    </p>
                    <p className="mt-0.5 text-sm text-zinc-200">
                      Ответов дано:{" "}
                      <span className="font-semibold">{candidateTurns}</span>
                      {averageScore !== null && (
                        <>
                          {" · "}Средний балл:{" "}
                          <span className="font-semibold text-emerald-300">
                            {averageScore}/100
                          </span>
                        </>
                      )}
                    </p>
                  </div>

                  <div className="flex items-center gap-2">
                    <Link
                      href="/tracker"
                      className="rounded-md border border-zinc-700 bg-zinc-900 px-3 py-1.5 text-xs font-medium text-zinc-200 hover:bg-zinc-800"
                    >
                      В трекер
                    </Link>
                    <button
                      type="button"
                      onClick={handleReset}
                      className="rounded-md bg-emerald-500 px-3 py-1.5 text-xs font-semibold text-zinc-950 hover:bg-emerald-400"
                    >
                      Ещё раунд
                    </button>
                  </div>
                </div>

                <div className="border-t border-zinc-800 pt-3">
                  <p className="text-xs font-semibold text-amber-400">
                    Чек-лист — что подтянуть перед собеседованием:
                  </p>
                  {finalChecklist.length > 0 ? (
                    <ul className="mt-2 space-y-1.5 text-xs text-zinc-300">
                      {finalChecklist.map((gap, i) => (
                        <li key={i} className="flex items-start gap-2">
                          <span className="mt-0.5 text-emerald-400">✓</span>
                          <span>{gap}</span>
                        </li>
                      ))}
                    </ul>
                  ) : (
                    <p className="mt-2 text-xs text-emerald-300">
                      Критичных незакрытых пробелов по итогам диалога не
                      осталось.
                    </p>
                  )}
                </div>
              </div>
            ) : (
              <div className="flex gap-2">
                <textarea
                  rows={2}
                  value={answer}
                  onChange={(e) => setAnswer(e.target.value)}
                  onKeyDown={(e) => {
                    if (e.key === "Enter" && !e.shiftKey) {
                      e.preventDefault();
                      void handleSendAnswer();
                    }
                  }}
                  placeholder="Напиши ответ (Enter — отправить, Shift+Enter — перенос)..."
                  className="flex-1 rounded-lg border border-zinc-700 bg-zinc-950 px-3 py-2 text-sm text-zinc-100 placeholder-zinc-500 focus:border-emerald-500 focus:outline-none"
                />
                <button
                  type="button"
                  onClick={() => void handleSendAnswer()}
                  disabled={isLoading || !answer.trim()}
                  className="inline-flex items-center justify-center rounded-lg bg-emerald-500 px-4 text-zinc-950 transition hover:bg-emerald-400 disabled:opacity-50"
                  aria-label="Отправить ответ"
                >
                  {isLoading ? (
                    <Loader2 className="h-4 w-4 animate-spin" />
                  ) : (
                    <Send className="h-4 w-4" />
                  )}
                </button>
              </div>
            )}
          </div>
        </section>
      </div>
    </main>
  );
}

export default function InterviewPage() {
  return (
    <Suspense
      fallback={
        <main className="mx-auto max-w-5xl px-4 py-8 text-sm text-zinc-400">
          Загрузка симулятора собеседования...
        </main>
      }
    >
      <InterviewPageContent />
    </Suspense>
  );
}