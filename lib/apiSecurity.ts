import { NextResponse } from "next/server";

interface RateBucket {
  timestamps: number[];
}

export interface ApiGuardOptions {
  bucket: string;
  limit: number;
  windowMs: number;
  maxBodyBytes?: number;
}

export type ApiGuardResult =
  | { ok: true; headers: Record<string, string> }
  | { ok: false; response: NextResponse };

const DEFAULT_MAX_BODY_BYTES = 60_000;
const MAX_RATE_KEYS = 500;

const globalForRateLimit = globalThis as unknown as {
  __vacancyCheckerRateMap?: Map<string, RateBucket>;
};

const rateStore =
  globalForRateLimit.__vacancyCheckerRateMap ??
  (globalForRateLimit.__vacancyCheckerRateMap = new Map<string, RateBucket>());

function parseCsvEnv(value: string | undefined): string[] {
  if (!value) return [];
  return value
    .split(",")
    .map((entry) => entry.trim())
    .filter(Boolean);
}

export function isAllowedOrigin(origin: string | null, req: Request): boolean {
  if (!origin) return true;

  try {
    if (origin === new URL(req.url).origin) return true;
  } catch {
    // ignore malformed req.url
  }

  const host = req.headers.get("x-forwarded-host") ?? req.headers.get("host");
  const proto =
    req.headers.get("x-forwarded-proto") ??
    (req.url.startsWith("https:") ? "https" : "http");
  if (host && origin === `${proto}://${host}`) return true;

  const allowedOrigins = parseCsvEnv(process.env.ALLOWED_ORIGINS);
  if (allowedOrigins.includes(origin)) return true;

  if (
    process.env.NODE_ENV !== "production" &&
    (origin === "http://localhost:3000" || origin === "http://127.0.0.1:3000")
  ) {
    return true;
  }

  if (origin.startsWith("chrome-extension://")) {
    const allowedExtIds = parseCsvEnv(process.env.ALLOWED_EXTENSION_IDS);
    if (allowedExtIds.length === 0) return true;
    const extId = origin.slice("chrome-extension://".length);
    return allowedExtIds.includes(extId);
  }

  return false;
}

export function buildCorsHeaders(req: Request): Record<string, string> {
  const origin = req.headers.get("origin");
  if (!origin || !isAllowedOrigin(origin, req)) {
    return { Vary: "Origin" };
  }

  return {
    "Access-Control-Allow-Origin": origin,
    "Access-Control-Allow-Methods": "POST, OPTIONS",
    "Access-Control-Allow-Headers": "Content-Type",
    "Access-Control-Max-Age": "86400",
    Vary: "Origin",
  };
}

function getClientIp(req: Request): string {
  const forwarded = req.headers.get("x-forwarded-for");
  if (forwarded) {
    const first = forwarded.split(",")[0]?.trim();
    if (first) return first;
  }
  const realIp = req.headers.get("x-real-ip")?.trim();
  return realIp || "unknown";
}

function pruneRateStore(now: number, windowMs: number) {
  if (rateStore.size <= MAX_RATE_KEYS) return;

  for (const [key, bucket] of rateStore.entries()) {
    const fresh = bucket.timestamps.filter((ts) => now - ts < windowMs);
    if (fresh.length === 0) {
      rateStore.delete(key);
    } else {
      bucket.timestamps = fresh;
    }
  }
}

export function guardApiRequest(
  req: Request,
  options: ApiGuardOptions
): ApiGuardResult {
  const origin = req.headers.get("origin");
  if (!isAllowedOrigin(origin, req)) {
    return {
      ok: false,
      response: NextResponse.json(
        { error: "Источник запроса (Origin) не разрешён." },
        { status: 403, headers: { Vary: "Origin" } }
      ),
    };
  }

  const corsHeaders = buildCorsHeaders(req);
  const maxBodyBytes = options.maxBodyBytes ?? DEFAULT_MAX_BODY_BYTES;
  const rawLength = req.headers.get("content-length");
  if (rawLength) {
    const contentLength = Number(rawLength);
    if (Number.isFinite(contentLength) && contentLength > maxBodyBytes) {
      return {
        ok: false,
        response: NextResponse.json(
          { error: "Слишком большой размер запроса." },
          { status: 413, headers: corsHeaders }
        ),
      };
    }
  }

  const now = Date.now();
  pruneRateStore(now, options.windowMs);

  const key = `${options.bucket}:${getClientIp(req)}`;
  const existing = rateStore.get(key);
  const fresh = existing
    ? existing.timestamps.filter((ts) => now - ts < options.windowMs)
    : [];

  if (fresh.length >= options.limit) {
    const retryAfterSec = Math.max(
      1,
      Math.ceil((fresh[0] + options.windowMs - now) / 1000)
    );
    return {
      ok: false,
      response: NextResponse.json(
        {
          error: `Слишком много запросов. Повтори попытку через ${retryAfterSec} сек.`,
        },
        {
          status: 429,
          headers: {
            ...corsHeaders,
            "Retry-After": String(retryAfterSec),
            "X-RateLimit-Limit": String(options.limit),
            "X-RateLimit-Remaining": "0",
          },
        }
      ),
    };
  }

  fresh.push(now);
  rateStore.set(key, { timestamps: fresh });

  return {
    ok: true,
    headers: {
      ...corsHeaders,
      "X-RateLimit-Limit": String(options.limit),
      "X-RateLimit-Remaining": String(Math.max(0, options.limit - fresh.length)),
    },
  };
}

export function handleOptions(req: Request): NextResponse {
  const origin = req.headers.get("origin");
  if (!isAllowedOrigin(origin, req)) {
    return NextResponse.json(
      { error: "Источник запроса (Origin) не разрешён." },
      { status: 403, headers: { Vary: "Origin" } }
    );
  }

  return new NextResponse(null, {
    status: 204,
    headers: buildCorsHeaders(req),
  });
}