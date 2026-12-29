import {
  importHistoryFromJson,
  loadTelemetry,
  recordTelemetry,
} from "@/lib/storage";
import type { HistoryItem, TelemetryEvent } from "@/types/vacancy";

function daysAgo(days: number): string {
  return new Date(Date.now() - days * 86_400_000).toISOString();
}

export function createDemoHistoryItems(): HistoryItem[] {
  return [
    {
      id: "demo-qa-novapay",
      createdAt: daysAgo(2),
      vacancyPreview:
        "Junior Manual QA Engineer (Remote) — NovaPay Systems. Тестирование веб-интерфейсов, составление чек-листов, работа с DevTools, Postman и SQL...",
      status: "interview",
      notes: "Созвон с тимлидом в четверг в 15:00",
      lastInterview: {
        averageScore: 82,
        answersCount: 5,
        finishedAt: daysAgo(1),
        checklist: [
          "Повторить структуру баг-репорта и разницу Severity vs Priority",
          "Потренироваться писать SQL-запросы с JOIN и GROUP BY",
        ],
      },
      result: {
        roleTitle: "Junior Manual QA Engineer",
        companyName: "NovaPay Systems",
        verdict: "apply",
        fitScore: 88,
        matchPercent: 88,
        summary:
          "Сильное совпадение по стеку ручного тестирования и формату работы; есть менторство для джуниоров и полная удалёнка.",
        strengths: [
          "Уверенная база Manual QA: тест-кейсы, чек-листы, баг-репорты",
          "Практика с Chrome DevTools, Postman и базовыми SQL-запросами",
          "Полностью удалённый формат и гибкий график под учёбу",
        ],
        gaps: [
          "Нет коммерческого опыта работы в команде",
          "Не указан опыт с CI/CD и базовой автоматизацией",
        ],
        redFlags: [],
        questionsForHr: [
          "Как устроен онбординг и код-ревью тест-кейсов в первые 2 месяца?",
          "Какие трекеры и системы тест-менеджмента используются (Jira, TestRail)?",
          "Есть ли план роста в сторону QA Automation?",
        ],
        coverLetter:
          "Здравствуйте! Меня заинтересовала позиция Junior Manual QA Engineer в NovaPay Systems. У меня есть база по теории тестирования, опыт составления тест-кейсов и баг-репортов, а также практика работы с Chrome DevTools, Postman и SQL на учебных проектах. Ищу полностью удалённую роль с сильным менторством, чтобы быстро включиться в задачи команды. Буду рад обсудить детали на коротком интервью!",
        meta: {
          model: "gemini-3.5-flash-lite",
          durationMs: 3840,
          attempts: 1,
          fallbackUsed: false,
        },
      },
    },
    {
      id: "demo-frontend-cloudgrid",
      createdAt: daysAgo(1),
      vacancyPreview:
        "Trainee Frontend Developer (React / Next.js) — CloudGrid Studio. Вёрстка интерфейсов на Tailwind CSS, работа с REST API и TypeScript...",
      status: "applied",
      notes: "Отправил короткий отклик через Djinni",
      result: {
        roleTitle: "Trainee Frontend Developer",
        companyName: "CloudGrid Studio",
        verdict: "maybe",
        fitScore: 67,
        matchPercent: 67,
        summary:
          "Хорошая база по стеку, но стоит заранее уточнить условия стажировки и объём задач с TypeScript.",
        strengths: [
          "Есть опыт с HTML, CSS, Tailwind CSS, React и Next.js",
          "Умение работать с Git и REST API в пет-проектах",
        ],
        gaps: [
          "Нет коммерческого опыта работы в команде",
          "Не указан опыт с CI/CD и базовой автоматизацией",
          "Мало практики с тестированием компонентов (Jest / Playwright)",
        ],
        redFlags: ["Не указан формат оплаты на время испытательного срока"],
        questionsForHr: [
          "Оплачивается ли стажировка с первого месяца и какая вилка?",
          "Над какими задачами работает Trainee — реальный продукт или внутренний проект?",
          "Сколько времени обычно занимает фидбэк после тестового?",
        ],
        coverLetter:
          "Привет! Увидел вакансию Trainee Frontend Developer в CloudGrid Studio. В учебных и собственных проектах работаю с Next.js, TypeScript и Tailwind CSS, подключаю REST API и слежу за аккуратностью кода. Хотел бы уточнить формат стажировки и пообщаться о возможных задачах в команде. Спасибо!",
        meta: {
          model: "gemini-3.8-flash",
          durationMs: 6420,
          attempts: 2,
          fallbackUsed: true,
        },
      },
    },
    {
      id: "demo-sales-rocketlead",
      createdAt: daysAgo(3),
      vacancyPreview:
        "Junior IT Support / Sales — RocketLead Agency. Холодные звонки, неоплачиваемое тестовое на 3 дня, график 6/1 и система штрафов...",
      status: "draft",
      notes: "",
      result: {
        roleTitle: "Junior IT Support / Sales",
        companyName: "RocketLead Agency",
        verdict: "risk",
        fitScore: 39,
        matchPercent: 39,
        summary:
          "Низкое совпадение с профилем и несколько явных организационных рисков: неоплачиваемое тестовое, переработки и штрафы.",
        strengths: [
          "Базовая техническая грамотность помогает понимать продукт",
          "Английский B1 подходит для переписки с клиентами",
        ],
        gaps: [
          "Нет опыта холодных продаж и выполнения KPI по звонкам",
          "Несовпадение с ожидаемым форматом работы (много созвонов)",
        ],
        redFlags: [
          "Неоплачиваемое тестовое задание на 3 дня",
          "График 6/1 с плавающими переработками",
          "Штрафы за опоздания и пропущенные звонки",
        ],
        questionsForHr: [
          "Оплачивается ли тестовый период в 3 дня и фиксируются ли задачи письменно?",
          "Какая часть времени уходит на звонки, а какая — на техническую поддержку?",
          "Как регулируются переработки и за что именно предусмотрены штрафы?",
        ],
        coverLetter:
          "Здравствуйте! Изучил вакансию Junior IT Support / Sales в RocketLead Agency. Перед отправкой тестового хотел бы уточнить условия оплаты стажировки, реальный график и долю технических задач в роли. Буду благодарен за короткий ответ.",
        meta: {
          model: "gemini-3.5-flash-lite",
          durationMs: 4190,
          attempts: 1,
          fallbackUsed: false,
        },
      },
    },
  ];
}

const DEMO_TELEMETRY_EVENTS: Omit<TelemetryEvent, "id" | "timestamp">[] = [
  {
    endpoint: "analyze",
    model: "gemini-3.5-flash-lite",
    durationMs: 3840,
    ok: true,
    attempts: 1,
    fallbackUsed: false,
  },
  {
    endpoint: "analyze",
    model: "gemini-3.8-flash",
    durationMs: 6420,
    ok: true,
    attempts: 2,
    fallbackUsed: true,
  },
  {
    endpoint: "letter",
    model: "gemini-3.5-flash-lite",
    durationMs: 2150,
    ok: true,
    attempts: 1,
    fallbackUsed: false,
  },
  {
    endpoint: "interview",
    model: "gemini-3.5-flash-lite",
    durationMs: 2980,
    ok: true,
    attempts: 1,
    fallbackUsed: false,
  },
  {
    endpoint: "interview",
    model: "gemini-3.8-flash",
    durationMs: 5310,
    ok: true,
    attempts: 3,
    fallbackUsed: true,
  },
  {
    endpoint: "analyze",
    model: "unknown",
    durationMs: 4920,
    ok: false,
    errorCode: "503",
  },
];

export function seedDemoTelemetry(): number {
  let telemetryAdded = 0;
  if (loadTelemetry().length === 0) {
    for (const event of DEMO_TELEMETRY_EVENTS) {
      recordTelemetry(event);
      telemetryAdded += 1;
    }
  }
  return telemetryAdded;
}

export function loadDemoData(): {
  imported: number;
  total: number;
  telemetryAdded: number;
} {
  const { imported, total } = importHistoryFromJson(
    JSON.stringify({
      version: 1,
      exportedAt: new Date().toISOString(),
      items: createDemoHistoryItems(),
    })
  );

  const telemetryAdded = seedDemoTelemetry();
  return { imported, total, telemetryAdded };
}