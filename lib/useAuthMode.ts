"use client";

import { useEffect, useState } from "react";
import { createClient } from "@/lib/supabase/client";

const isSupabaseConfigured = Boolean(
  process.env.NEXT_PUBLIC_SUPABASE_URL &&
    process.env.NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY
);

export interface AuthModeState {
  userId: string | null;
  authReady: boolean;
  isCloud: boolean;
  syncVersion: number;
}

export function useAuthMode(): AuthModeState {
  const [userId, setUserId] = useState<string | null>(null);
  const [authReady, setAuthReady] = useState<boolean>(!isSupabaseConfigured);
  const [syncVersion, setSyncVersion] = useState(0);

  useEffect(() => {
    if (!isSupabaseConfigured) return;

    let active = true;
    const supabase = createClient();

    const {
      data: { subscription },
    } = supabase.auth.onAuthStateChange((event, session) => {
      if (!active || event === "INITIAL_SESSION") return;
      setUserId(session?.user.id ?? null);
      setAuthReady(true);
    });

    supabase.auth
      .getUser()
      .then(({ data }) => {
        if (!active) return;
        setUserId(data.user?.id ?? null);
        setAuthReady(true);
      })
      .catch(() => {
        if (!active) return;
        setUserId(null);
        setAuthReady(true);
      });

    function handleCloudSynced() {
      if (!active) return;
      setSyncVersion((prev) => prev + 1);
    }

    window.addEventListener(
      "ai-vacancy-checker:cloud-synced",
      handleCloudSynced
    );

    return () => {
      active = false;
      subscription.unsubscribe();
      window.removeEventListener(
        "ai-vacancy-checker:cloud-synced",
        handleCloudSynced
      );
    };
  }, []);

  return {
    userId,
    authReady,
    isCloud: Boolean(userId),
    syncVersion,
  };
}