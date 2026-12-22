import Link from "next/link";
import {
  ArrowRight,
  CheckCircle2,
  Gauge,
  HelpCircle,
  Kanban,
  Mail,
  ShieldCheck,
} from "lucide-react";

const FEATURES = [
  {
    icon: ShieldCheck,
    title: "Честный скоринг и красные флаги",
    description:
      "Сравнивает вакансию с твоим стеком, уровнем и ограничениями (удалёнка, созвоны, тестовые) и выдаёт вердикт.",
  },
  {
    icon: Mail,
    title: "Гибкие сопроводительные письма",
    description:
      "Выбирай язык (Авто, RU, UK, EN) и формат — короткое сообщение для Telegram/LinkedIn или полный отклик.",
  },
  {
    icon: HelpCircle,
    title: "Вопросы к HR и тимлиду",
    description:
      "Автоматически формирует острые вопросы, чтобы вскрыть скрытые требования и реальные условия до оффера.",
  },
  {
    icon: Gauge,
    title: "Fallback и observability",
    description:
      "Серверный роут с цепочкой моделей Gemini, Zod-валидацией схемы и замером времени ответа на каждой карточке.",
  },
];

export default function LandingPage() {
  return (
    <main className="mx-auto max-w-6xl px-4 py-12">
      <section className="rounded-2xl border border-zinc-800 bg-gradient-to-b from-zinc-900/90 to-zinc-950 p-8 sm:p-12">
        <div className="inline-flex items-center gap-2 rounded-full border border-emerald-500/30 bg-emerald-500/10 px-3 py-1 text-xs font-medium text-emerald-300">
          <CheckCircle2 className="h-3.5 w-3.5" />
          Next.js App Router · Zod · Gemini Fallback
        </div>

        <h1 className="mt-5 max-w-3xl text-3xl font-bold tracking-tight text-zinc-100 sm:text-5xl">
          Не трать часы на отклики в пустоту — проверяй вакансии за 2 секунды
        </h1>

        <p className="mt-4 max-w-2xl text-base leading-relaxed text-zinc-400">
          AI Vacancy Checker оценивает совпадение с твоим профилем, подсвечивает
          риски, готовит вопросы к HR и пишет персонализированное письмо под
          нужный канал.
        </p>

        <div className="mt-8 flex flex-wrap gap-3">
          <Link
            href="/check"
            className="inline-flex items-center gap-2 rounded-xl bg-emerald-500 px-5 py-3 text-sm font-semibold text-zinc-950 transition hover:bg-emerald-400"
          >
            Открыть анализатор
            <ArrowRight className="h-4 w-4" />
          </Link>
          <Link
            href="/tracker"
            className="inline-flex items-center gap-2 rounded-xl border border-zinc-700 bg-zinc-900 px-5 py-3 text-sm font-semibold text-zinc-200 transition hover:border-zinc-500 hover:bg-zinc-800"
          >
            <Kanban className="h-4 w-4 text-emerald-400" />
            Трекер откликов
          </Link>
        </div>
      </section>

      <section className="mt-10 grid gap-4 sm:grid-cols-2">
        {FEATURES.map(({ icon: Icon, title, description }) => (
          <div
            key={title}
            className="rounded-xl border border-zinc-800 bg-zinc-900/50 p-5"
          >
            <div className="flex h-9 w-9 items-center justify-center rounded-lg bg-emerald-500/10 text-emerald-400">
              <Icon className="h-4 w-4" />
            </div>
            <h2 className="mt-3.5 text-base font-semibold text-zinc-100">
              {title}
            </h2>
            <p className="mt-1.5 text-sm leading-relaxed text-zinc-400">
              {description}
            </p>
          </div>
        ))}
      </section>
    </main>
  );
}