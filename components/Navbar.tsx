"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";
import { Briefcase, Kanban, Scale, Sparkles } from "lucide-react";
import { AuthButton } from "@/components/AuthButton";

const NAV_ITEMS = [
  { href: "/", label: "Обзор", icon: Briefcase },
  { href: "/check", label: "Анализатор", icon: Sparkles },
  { href: "/compare", label: "Сравнение", icon: Scale },
  { href: "/tracker", label: "Трекер", icon: Kanban },
];

export function Navbar() {
  const pathname = usePathname();

  return (
    <header className="sticky top-0 z-30 border-b border-zinc-800/90 bg-zinc-950/85 backdrop-blur">
      <div className="mx-auto flex max-w-6xl items-center justify-between gap-2 px-3 py-3.5 sm:gap-4 sm:px-4">
        <Link href="/" className="flex min-w-0 shrink-0 items-center gap-2 sm:gap-2.5">
          <div className="flex h-8 w-8 items-center justify-center rounded-xl bg-emerald-500/15 text-emerald-400 sm:h-9 sm:w-9">
            <Briefcase className="h-4 w-4" />
          </div>
          <div className="leading-tight">
            <span className="block truncate text-xs font-bold text-zinc-100 sm:text-sm">
              AI Vacancy Checker
            </span>
            <span className="hidden text-[11px] text-zinc-500 sm:block">
              Career Copilot &amp; ATS Fit
            </span>
          </div>
        </Link>

        <div className="flex shrink-0 items-center gap-1.5 sm:gap-3">
          <nav className="flex items-center gap-1 sm:gap-1.5">
            {NAV_ITEMS.map(({ href, label, icon: Icon }) => {
              const isActive =
                href === "/" ? pathname === "/" : pathname.startsWith(href);

              return (
                <Link
                  key={href}
                  href={href}
                  title={label}
                  aria-label={label}
                  className={`inline-flex items-center gap-1.5 whitespace-nowrap rounded-lg px-2 py-1.5 text-xs font-medium transition sm:px-3 ${
                    isActive
                      ? "bg-emerald-500/15 text-emerald-300 ring-1 ring-emerald-500/40"
                      : "text-zinc-400 hover:bg-zinc-900 hover:text-zinc-100"
                  }`}
                >
                  <Icon className="h-3.5 w-3.5 shrink-0" />
                  <span className="hidden sm:inline">{label}</span>
                </Link>
              );
            })}
          </nav>

          <div className="hidden h-5 w-px bg-zinc-800 sm:block" />

          <AuthButton />
        </div>
      </div>
    </header>
  );
}