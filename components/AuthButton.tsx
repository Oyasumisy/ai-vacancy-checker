"use client";

import { useEffect, useState } from "react";
import { useRouter } from "next/navigation";
import type { User as SupabaseUser } from "@supabase/supabase-js";
import { Loader2, LogOut, User } from "lucide-react";
import { createClient } from "@/lib/supabase/client";

const isSupabaseConfigured = Boolean(
  process.env.NEXT_PUBLIC_SUPABASE_URL &&
    process.env.NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY
);

export function AuthButton() {
  const router = useRouter();
  const [user, setUser] = useState<SupabaseUser | null>(null);
  const [loading, setLoading] = useState(isSupabaseConfigured);
  const [busy, setBusy] = useState(false);
  const [failedAvatarUrl, setFailedAvatarUrl] = useState<string | null>(null);
  const [authError, setAuthError] = useState<string | null>(null);

  useEffect(() => {
    if (!isSupabaseConfigured) return;

    let isMounted = true;
    const supabase = createClient();

    const {
      data: { subscription },
    } = supabase.auth.onAuthStateChange((_event, session) => {
      if (!isMounted) return;
      setUser(session?.user ?? null);
      setLoading(false);
    });

    supabase.auth
      .getUser()
      .then(({ data }) => {
        if (!isMounted) return;
        setUser(data.user ?? null);
        setLoading(false);
      })
      .catch(() => {
        if (!isMounted) return;
        setLoading(false);
      });

    return () => {
      isMounted = false;
      subscription.unsubscribe();
    };
  }, []);

  async function handleSignIn() {
    if (!isSupabaseConfigured) return;
    setBusy(true);
    setAuthError(null);

    try {
      const supabase = createClient();
      const { error } = await supabase.auth.signInWithOAuth({
        provider: "google",
        options: {
          redirectTo: `${window.location.origin}/auth/callback`,
        },
      });

      if (error) {
        setAuthError("Ошибка входа");
        setBusy(false);
      }
    } catch {
      setAuthError("Ошибка входа");
      setBusy(false);
    }
  }

  async function handleSignOut() {
    if (!isSupabaseConfigured) return;
    setBusy(true);
    setAuthError(null);

    try {
      const supabase = createClient();
      const { error } = await supabase.auth.signOut({ scope: "local" });
      if (error) {
        setAuthError("Не удалось выйти");
      } else {
        setUser(null);
        router.refresh();
      }
    } finally {
      setBusy(false);
    }
  }

  if (!isSupabaseConfigured) {
    return null;
  }

  if (loading) {
    return (
      <div
        aria-hidden="true"
        className="h-8 w-8 animate-pulse rounded-lg bg-zinc-900 sm:w-[76px]"
      />
    );
  }

  if (user) {
    const metadata = user.user_metadata as
      | { full_name?: string; name?: string; avatar_url?: string }
      | undefined;
    const displayName =
      metadata?.full_name ?? metadata?.name ?? user.email ?? "Аккаунт";
    const avatarUrl = metadata?.avatar_url ?? null;
    const showAvatar = Boolean(avatarUrl && failedAvatarUrl !== avatarUrl);

    return (
      <div className="flex items-center gap-1.5">
        <div
          title={user.email ?? displayName}
          className="flex h-8 items-center gap-2 rounded-lg border border-zinc-800 bg-zinc-900/70 px-1.5 text-xs font-medium text-zinc-200 sm:px-2.5"
        >
          {showAvatar ? (
            <img
              src={avatarUrl!}
              alt={displayName}
              referrerPolicy="no-referrer"
              onError={() => setFailedAvatarUrl(avatarUrl)}
              className="h-5 w-5 rounded-full object-cover"
            />
          ) : (
            <User className="h-3.5 w-3.5 text-zinc-400" />
          )}
          <span className="hidden max-w-[120px] truncate md:inline">
            {displayName}
          </span>
        </div>

        <button
          type="button"
          onClick={handleSignOut}
          disabled={busy}
          title="Выйти"
          aria-label="Выйти"
          className="inline-flex h-8 w-8 items-center justify-center gap-1.5 rounded-lg border border-zinc-800 text-xs font-medium text-zinc-400 transition hover:bg-zinc-900 hover:text-zinc-100 disabled:opacity-50 lg:w-auto lg:px-2.5"
        >
          {busy ? (
            <Loader2 className="h-3.5 w-3.5 animate-spin" />
          ) : (
            <LogOut className="h-3.5 w-3.5" />
          )}
          <span className="hidden lg:inline">Выйти</span>
        </button>

        {authError && (
          <span className="hidden text-[11px] text-red-400 xl:inline">
            {authError}
          </span>
        )}
      </div>
    );
  }

  return (
    <div className="flex items-center gap-1.5">
      <button
        type="button"
        onClick={handleSignIn}
        disabled={busy}
        title="Войти через Google"
        aria-label="Войти через Google"
        className="inline-flex h-8 w-8 items-center justify-center gap-1.5 whitespace-nowrap rounded-lg border border-zinc-800 bg-zinc-900/70 text-xs font-medium text-zinc-200 transition hover:border-zinc-700 hover:bg-zinc-900 hover:text-zinc-100 disabled:opacity-50 sm:w-auto sm:px-2.5"
      >
        {busy ? (
          <Loader2 className="h-3.5 w-3.5 animate-spin" />
        ) : (
          <svg
            aria-hidden="true"
            viewBox="0 0 24 24"
            className="h-3.5 w-3.5 shrink-0"
          >
            <path
              fill="#4285F4"
              d="M23.49 12.27c0-.79-.07-1.54-.2-2.27H12v4.51h6.47a5.54 5.54 0 0 1-2.4 3.63v3h3.88c2.27-2.09 3.54-5.17 3.54-8.87Z"
            />
            <path
              fill="#34A853"
              d="M12 24c3.24 0 5.95-1.08 7.93-2.91l-3.88-3c-1.08.72-2.45 1.16-4.05 1.16-3.12 0-5.77-2.11-6.72-4.96H1.29v3.09A12 12 0 0 0 12 24Z"
            />
            <path
              fill="#FBBC05"
              d="M5.28 14.29a7.18 7.18 0 0 1 0-4.58V6.62H1.29a12 12 0 0 0 0 10.76l3.99-3.09Z"
            />
            <path
              fill="#EA4335"
              d="M12 4.75c1.77 0 3.35.61 4.6 1.8l3.42-3.42C17.95 1.19 15.24 0 12 0A12 12 0 0 0 1.29 6.62l3.99 3.09c.95-2.85 3.6-4.96 6.72-4.96Z"
            />
          </svg>
        )}
        <span className="hidden sm:inline">Войти</span>
      </button>
      {authError && (
        <span className="hidden text-[11px] text-red-400 xl:inline">
          {authError}
        </span>
      )}
    </div>
  );
}