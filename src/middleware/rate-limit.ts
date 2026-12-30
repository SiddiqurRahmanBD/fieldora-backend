import { createHmac } from "node:crypto";
import { isIP } from "node:net";
import { type Duration, Ratelimit } from "@upstash/ratelimit";
import { Redis } from "@upstash/redis";
import type { Request, RequestHandler } from "express";
import { env, requiresSharedRateLimitStore } from "../config/env.js";
import { logger } from "../lib/logger.js";
import { sendFailure } from "../shared/utils/api-response.js";

export interface RateLimitPolicy {
  name: string;
  limit: number;
  windowMs: number;
}

interface RateLimitResult {
  success: boolean;
  reset: number;
}

export interface RateLimitStore {
  limit(policy: RateLimitPolicy, key: string): Promise<RateLimitResult>;
}

const PRODUCTION_DEMO_LOGIN_LIMIT = 10;
const DEVELOPMENT_DEMO_LOGIN_LIMIT = 60;
const PRODUCTION_SESSION_LIMIT = 120;
const DEVELOPMENT_SESSION_LIMIT = 300;
const PRODUCTION_REFRESH_LIMIT = 30;
const DEVELOPMENT_REFRESH_LIMIT = 120;

export function resolveDemoLoginRateLimitPolicy(
  nodeEnv: "development" | "test" | "production",
): RateLimitPolicy {
  return {
    name: "demo-login",
    limit: nodeEnv === "development" ? DEVELOPMENT_DEMO_LOGIN_LIMIT : PRODUCTION_DEMO_LOGIN_LIMIT,
    windowMs: 15 * 60_000,
  };
}

export function resolveSessionRateLimitPolicy(
  nodeEnv: "development" | "test" | "production",
): RateLimitPolicy {
  return {
    name: "session",
    limit: nodeEnv === "development" ? DEVELOPMENT_SESSION_LIMIT : PRODUCTION_SESSION_LIMIT,
    windowMs: 15 * 60_000,
  };
}

export function resolveRefreshRateLimitPolicy(
  nodeEnv: "development" | "test" | "production",
): RateLimitPolicy {
  return {
    name: "refresh",
    limit: nodeEnv === "development" ? DEVELOPMENT_REFRESH_LIMIT : PRODUCTION_REFRESH_LIMIT,
    windowMs: 15 * 60_000,
  };
}

const policies = {
  login: { name: "login", limit: 10, windowMs: 15 * 60_000 },
  demoLogin: { name: "demo-login", limit: PRODUCTION_DEMO_LOGIN_LIMIT, windowMs: 15 * 60_000 },
  registration: { name: "registration", limit: 5, windowMs: 60 * 60_000 },
  googleLogin: { name: "google-login", limit: 10, windowMs: 15 * 60_000 },
  refresh: { name: "refresh", limit: PRODUCTION_REFRESH_LIMIT, windowMs: 15 * 60_000 },
  passwordChange: { name: "password-change", limit: 5, windowMs: 15 * 60_000 },
  googleLink: { name: "google-link", limit: 5, windowMs: 15 * 60_000 },
  general: { name: "general-api", limit: 300, windowMs: 15 * 60_000 },
} satisfies Record<string, RateLimitPolicy>;

export { policies as rateLimitPolicies };

export function createInMemoryRateLimitStore(now: () => number = Date.now): RateLimitStore {
  const buckets = new Map<string, { count: number; reset: number }>();
  return {
    async limit(policy, key) {
      const bucketKey = `${policy.name}:${key}`;
      let bucket = buckets.get(bucketKey);
      const currentTime = now();
      if (!bucket || bucket.reset <= currentTime) {
        bucket = { count: 0, reset: currentTime + policy.windowMs };
        buckets.set(bucketKey, bucket);
      }
      bucket.count += 1;
      return { success: bucket.count <= policy.limit, reset: bucket.reset };
    },
  };
}

export interface UpstashRateLimitProvider {
  slidingWindow(limit: number, duration: Duration): unknown;
  createLimiter(options: {
    redis: Redis;
    limiter: unknown;
    prefix: string;
    analytics: false;
  }): UpstashLimiter;
}

interface UpstashLimiter {
  limit(key: string): Promise<RateLimitResult>;
}

const upstashRateLimitProvider: UpstashRateLimitProvider = {
  slidingWindow: (limit, duration) => Ratelimit.slidingWindow(limit, duration),
  createLimiter: (options) => new Ratelimit(options as ConstructorParameters<typeof Ratelimit>[0]),
};

export function createUpstashRateLimitStore(
  redis: Redis,
  provider: UpstashRateLimitProvider = upstashRateLimitProvider,
): RateLimitStore {
  const limiters = new Map<string, UpstashLimiter>();
  return {
    async limit(policy, key) {
      let limiter = limiters.get(policy.name);
      if (!limiter) {
        limiter = provider.createLimiter({
          redis,
          limiter: provider.slidingWindow(policy.limit, `${policy.windowMs} ms` as Duration),
          prefix: `fieldora:ratelimit:${policy.name}`,
          analytics: false,
        });
        limiters.set(policy.name, limiter);
      }
      const result = await limiter.limit(key);
      return { success: result.success, reset: result.reset };
    },
  };
}

export function createRateLimitStore(configuration: {
  nodeEnv: "development" | "test" | "production";
  sharedStoreRequired?: boolean;
  redisUrl?: string;
  redisToken?: string;
}): RateLimitStore {
  const sharedStoreRequired =
    configuration.sharedStoreRequired ?? configuration.nodeEnv === "production";
  if (!sharedStoreRequired) return createInMemoryRateLimitStore();
  if (!configuration.redisUrl || !configuration.redisToken) {
    throw new Error("Production rate limiting requires Upstash Redis configuration.");
  }
  return createUpstashRateLimitStore(
    new Redis({ url: configuration.redisUrl, token: configuration.redisToken }),
  );
}

export interface RateLimitKeyDeriver {
  forIp(ip: string): string;
  forUserAndIp(userId: string, ip: string): string;
}

export function createRateLimitKeyDeriver(secret: string): RateLimitKeyDeriver {
  if (!/^[A-Za-z0-9_-]+$/.test(secret)) {
    throw new Error("Rate-limit HMAC secret is invalid.");
  }
  const secretBytes = Buffer.from(secret, "base64url");
  if (secretBytes.length < 32 || secretBytes.toString("base64url") !== secret) {
    throw new Error("Rate-limit HMAC secret is invalid.");
  }
  const opaqueIdentifier = (scope: string, value: string) =>
    createHmac("sha256", secret).update(scope).update("\0").update(value).digest("hex");
  return {
    forIp: (ip) => `ip:${opaqueIdentifier("ip", ip)}`,
    forUserAndIp: (userId, ip) => `user-ip:${opaqueIdentifier("user-ip", `${userId}\0${ip}`)}`,
  };
}

export function resolveClientIp(
  request: Pick<Request, "headers" | "socket">,
  options: { trustedProxy: "direct" | "vercel"; vercelRuntime: boolean },
): string {
  if (options.trustedProxy === "vercel" && options.vercelRuntime) {
    const forwarded = request.headers["x-forwarded-for"];
    const raw = Array.isArray(forwarded) ? forwarded[0] : forwarded;
    // Vercel overwrites this header at its edge. Parse only the first address; never
    // pass the complete forwarding chain to the rate limiter.
    const candidate = typeof raw === "string" ? raw.split(",", 1)[0]?.trim() : undefined;
    if (candidate && isIP(candidate)) return candidate;
    return "unknown";
  }

  const remoteAddress = request.socket.remoteAddress;
  return remoteAddress && isIP(remoteAddress) ? remoteAddress : "unknown";
}

export function resolveRequiredClientIp(
  request: Pick<Request, "headers" | "socket">,
  options: { trustedProxy: "direct" | "vercel"; vercelRuntime: boolean },
): string {
  const ip = resolveClientIp(request, options);
  if (ip === "unknown") throw new Error("Client IP is unavailable for rate limiting.");
  return ip;
}

export function createRateLimitMiddleware(
  store: RateLimitStore,
  policy: RateLimitPolicy,
  keyForRequest: (request: Request) => string,
  onStoreFailure: (input: { policy: string }) => void = reportStoreFailure,
): RequestHandler {
  return async (request, response, next) => {
    let key: string;
    try {
      key = keyForRequest(request);
    } catch {
      sendFailure(response, 503, "Service is temporarily unavailable.", [
        { code: "RATE_LIMIT_UNAVAILABLE", message: "Service is temporarily unavailable." },
      ]);
      return;
    }

    try {
      const result = await store.limit(policy, key);
      if (result.success) {
        next();
        return;
      }

      const retryAfterSeconds = Math.max(1, Math.ceil((result.reset - Date.now()) / 1000));
      response.setHeader("Retry-After", String(retryAfterSeconds));
      sendFailure(response, 429, "Too many requests. Please try again later.", [
        { code: "RATE_LIMIT_EXCEEDED", message: "Too many requests. Please try again later." },
      ]);
    } catch {
      try {
        onStoreFailure({ policy: policy.name });
      } catch {
        // Diagnostics must never change the fail-closed response path.
      }
      sendFailure(response, 503, "Service is temporarily unavailable.", [
        { code: "RATE_LIMIT_UNAVAILABLE", message: "Service is temporarily unavailable." },
      ]);
    }
  };
}

export function createThrottledStoreFailureReporter(
  warn: (input: { event: string; policy: string }) => void,
  now: () => number = Date.now,
  throttleMs = 60_000,
) {
  const lastWarningByPolicy = new Map<string, number>();
  return (input: { policy: string }) => {
    const currentTime = now();
    const lastWarningAt = lastWarningByPolicy.get(input.policy);
    if (lastWarningAt !== undefined && currentTime - lastWarningAt < throttleMs) return;
    lastWarningByPolicy.set(input.policy, currentTime);
    warn({
      event: "rate_limit_store_unavailable",
      policy: input.policy,
    });
  };
}

const reportStoreFailure = createThrottledStoreFailureReporter((metadata) => {
  logger.warn(metadata, "Rate limit store unavailable");
});

const rateLimitKeyDeriver = createRateLimitKeyDeriver(
  env.RATE_LIMIT_HMAC_SECRET ?? Buffer.alloc(32).toString("base64url"),
);

export const clientIpKey = (request: Request): string =>
  rateLimitKeyDeriver.forIp(
    resolveRequiredClientIp(request, {
      trustedProxy: env.RATE_LIMIT_TRUSTED_PROXY,
      vercelRuntime: process.env.VERCEL === "1",
    }),
  );

export const userAndIpKey = (request: Request & { authenticatedUser?: { id: string } }): string =>
  rateLimitKeyDeriver.forUserAndIp(
    request.authenticatedUser?.id ?? "unauthenticated",
    resolveRequiredClientIp(request, {
      trustedProxy: env.RATE_LIMIT_TRUSTED_PROXY,
      vercelRuntime: process.env.VERCEL === "1",
    }),
  );

export const rateLimitStore = createRateLimitStore({
  nodeEnv: env.NODE_ENV,
  sharedStoreRequired: requiresSharedRateLimitStore(env),
  ...(env.UPSTASH_REDIS_REST_URL ? { redisUrl: env.UPSTASH_REDIS_REST_URL } : {}),
  ...(env.UPSTASH_REDIS_REST_TOKEN ? { redisToken: env.UPSTASH_REDIS_REST_TOKEN } : {}),
});
