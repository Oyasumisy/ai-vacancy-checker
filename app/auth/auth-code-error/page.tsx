import Link from "next/link";

export default function AuthCodeErrorPage() {
  return (
    <main className="flex min-h-[60vh] items-center justify-center p-6">
      <div className="w-full max-w-md rounded-xl border border-neutral-500/25 p-6 text-center">
        <h1 className="text-xl font-semibold">Не удалось выполнить вход</h1>
        <p className="mt-2 text-sm opacity-80">
          Вход через Google был отменён или ссылка авторизации устарела.
          Гостевой режим продолжает работать — можно вернуться и попробовать
          снова.
        </p>
        <Link
          href="/"
          className="mt-5 inline-flex items-center justify-center rounded-lg border border-neutral-500/30 px-4 py-2 text-sm font-medium transition hover:bg-neutral-500/10"
        >
          На главную
        </Link>
      </div>
    </main>
  );
}