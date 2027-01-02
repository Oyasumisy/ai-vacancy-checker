import { afterEach, describe, expect, it, vi } from "vitest";
import {
  buildCorsHeaders,
  guardApiRequest,
  handleOptions,
  isAllowedOrigin,
} from "@/lib/apiSecurity";

const BASE_URL = "https://ai-vacancy-checker.vercel.app/api/analyze";

function makeReq(
  headers: Record<string, string> = {},
  url = BASE_URL,
  method = "POST"
): Request {
  return new Request(url, { method, headers });
}

afterEach(() => {
  vi.unstubAllEnvs();
  vi.useRealTimers();
});

describe("isAllowedOrigin", () => {
  it("allows missing origin and exact same-origin requests", () => {
    expect(isAllowedOrigin(null, makeReq())).toBe(true);
    expect(
      isAllowedOrigin("https://ai-vacancy-checker.vercel.app", makeReq())
    ).toBe(true);
  });

  it("matches x-forwarded-host and x-forwarded-proto", () => {
    const req = makeReq({
      "x-forwarded-host": "preview.example.app",
      "x-forwarded-proto": "https",
    });
    expect(isAllowedOrigin("https://preview.example.app", req)).toBe(true);
    expect(isAllowedOrigin("https://other.example.app", req)).toBe(false);
  });

  it("allows localhost in non-production and blocks it in production", () => {
    expect(isAllowedOrigin("http://localhost:3000", makeReq())).toBe(true);

    vi.stubEnv("NODE_ENV", "production");
    expect(isAllowedOrigin("http://localhost:3000", makeReq())).toBe(false);
  });

  it("respects ALLOWED_ORIGINS CSV list", () => {
    vi.stubEnv("ALLOWED_ORIGINS", " https://a.example , https://b.example ");
    expect(isAllowedOrigin("https://a.example", makeReq())).toBe(true);
    expect(isAllowedOrigin("https://c.example", makeReq())).toBe(false);
  });

  it("checks ALLOWED_EXTENSION_IDS when configured", () => {
    vi.stubEnv("ALLOWED_EXTENSION_IDS", "");
    expect(isAllowedOrigin("chrome-extension://any-id", makeReq())).toBe(true);

    vi.stubEnv("ALLOWED_EXTENSION_IDS", "ext-one, ext-two");
    expect(isAllowedOrigin("chrome-extension://ext-one", makeReq())).toBe(true);
    expect(isAllowedOrigin("chrome-extension://evil-ext", makeReq())).toBe(
      false
    );
  });
});

describe("buildCorsHeaders", () => {
  it("returns CORS headers for allowed origin and only Vary for disallowed", () => {
    const allowedReq = makeReq({
      origin: "https://ai-vacancy-checker.vercel.app",
    });
    expect(buildCorsHeaders(allowedReq)).toMatchObject({
      "Access-Control-Allow-Origin": "https://ai-vacancy-checker.vercel.app",
      "Access-Control-Allow-Methods": "POST, OPTIONS",
      "Access-Control-Allow-Headers": "Content-Type",
      Vary: "Origin",
    });

    const evilReq = makeReq({ origin: "https://evil.example" });
    expect(buildCorsHeaders(evilReq)).toEqual({ Vary: "Origin" });
  });
});

describe("guardApiRequest", () => {
  it("returns 403 for disallowed origin", () => {
    const result = guardApiRequest(
      makeReq({ origin: "https://evil.example" }),
      {
        bucket: "origin-test-1",
        limit: 5,
        windowMs: 10_000,
      }
    );

    expect(result.ok).toBe(false);
    if (!result.ok) {
      expect(result.response.status).toBe(403);
      expect(result.response.headers.get("Vary")).toBe("Origin");
    }
  });

  it("returns 413 when content-length exceeds maxBodyBytes", () => {
    const result = guardApiRequest(makeReq({ "content-length": "60001" }), {
      bucket: "size-test-1",
      limit: 5,
      windowMs: 10_000,
    });

    expect(result.ok).toBe(false);
    if (!result.ok) {
      expect(result.response.status).toBe(413);
    }
  });

  it("enforces rate limit per IP and resets after windowMs", () => {
    vi.useFakeTimers();
    vi.setSystemTime(new Date("2027-01-02T10:00:00.000Z"));

    const opts = { bucket: "rate-test-1", limit: 2, windowMs: 10_000 };
    const ip1 = () => makeReq({ "x-forwarded-for": "10.0.0.1, 10.0.0.2" });
    const ip2 = () => makeReq({ "x-forwarded-for": "10.0.0.99" });

    const first = guardApiRequest(ip1(), opts);
    const second = guardApiRequest(ip1(), opts);
    const third = guardApiRequest(ip1(), opts);
    const otherIp = guardApiRequest(ip2(), opts);

    expect(first.ok).toBe(true);
    if (first.ok) expect(first.headers["X-RateLimit-Remaining"]).toBe("1");

    expect(second.ok).toBe(true);
    if (second.ok) expect(second.headers["X-RateLimit-Remaining"]).toBe("0");

    expect(third.ok).toBe(false);
    if (!third.ok) {
      expect(third.response.status).toBe(429);
      expect(third.response.headers.get("X-RateLimit-Limit")).toBe("2");
      expect(third.response.headers.get("Retry-After")).toBe("10");
    }

    expect(otherIp.ok).toBe(true);

    vi.advanceTimersByTime(10_001);
    const afterWindow = guardApiRequest(ip1(), opts);
    expect(afterWindow.ok).toBe(true);
  });
});

describe("handleOptions", () => {
  it("returns 204 for allowed origin and 403 for disallowed origin", () => {
    const okRes = handleOptions(
      makeReq(
        { origin: "https://ai-vacancy-checker.vercel.app" },
        BASE_URL,
        "OPTIONS"
      )
    );
    expect(okRes.status).toBe(204);
    expect(okRes.headers.get("Access-Control-Allow-Origin")).toBe(
      "https://ai-vacancy-checker.vercel.app"
    );

    const blockedRes = handleOptions(
      makeReq({ origin: "https://evil.example" }, BASE_URL, "OPTIONS")
    );
    expect(blockedRes.status).toBe(403);
  });
});