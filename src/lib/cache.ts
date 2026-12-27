import { Redis } from "@upstash/redis";
import { env } from "../config/env.js";
import { logger } from "./logger.js";

export interface CacheStore {
  get<T>(key: string): Promise<T | null>;
  set<T>(key: string, value: T, ttlSeconds: number): Promise<void>;
  getVersion(namespace: string): Promise<string>;
  bumpVersion(namespace: string): Promise<void>;
}

export const cacheNamespaces = {
  catalog: "fieldora:cache:catalog",
} as const;

export const cacheTtlSeconds = {
  publicCategories: 300,
  publicServices: 180,
  publicServiceDetail: 300,
} as const;

export function buildCacheKey(
  namespace: string,
  version: string,
  resource: string,
  params: Record<string, string | number | boolean | undefined>,
): string {
  const sortedEntries = Object.entries(params)
    .filter(([, value]) => value !== undefined)
    .sort(([a], [b]) => a.localeCompare(b))
    .map(([key, value]) => `${key}=${encodeURIComponent(String(value))}`);
  return `${namespace}:v${version}:${resource}:${sortedEntries.join("&") || "default"}`;
}

export function createInMemoryCacheStore(now: () => number = Date.now): CacheStore {
  const entries = new Map<string, { value: unknown; expiresAt: number }>();
  const versions = new Map<string, number>();

  return {
    async get<T>(key: string): Promise<T | null> {
      const entry = entries.get(key);
      if (!entry) return null;
      if (entry.expiresAt <= now()) {
        entries.delete(key);
        return null;
      }
      return entry.value as T;
    },
    async set<T>(key: string, value: T, ttlSeconds: number): Promise<void> {
      if (!Number.isFinite(ttlSeconds) || ttlSeconds <= 0) return;
      entries.set(key, { value, expiresAt: now() + ttlSeconds * 1_000 });
    },
    async getVersion(namespace: string): Promise<string> {
      return String(versions.get(namespace) ?? 1);
    },
    async bumpVersion(namespace: string): Promise<void> {
      const next = (versions.get(namespace) ?? 1) + 1;
      versions.set(namespace, next);
    },
  };
}

export function createUpstashCacheStore(redis: Redis): CacheStore {
  const versionKey = (namespace: string) => `${namespace}:version`;

  return {
    async get<T>(key: string): Promise<T | null> {
      const value = await redis.get<T>(key);
      return value ?? null;
    },
    async set<T>(key: string, value: T, ttlSeconds: number): Promise<void> {
      if (!Number.isFinite(ttlSeconds) || ttlSeconds <= 0) return;
      await redis.set(key, value, { ex: Math.floor(ttlSeconds) });
    },
    async getVersion(namespace: string): Promise<string> {
      const value = await redis.get<number | string>(versionKey(namespace));
      return value === null || value === undefined ? "1" : String(value);
    },
    async bumpVersion(namespace: string): Promise<void> {
      await redis.incr(versionKey(namespace));
    },
  };
}

export function createNoopCacheStore(): CacheStore {
  return {
    async get() {
      return null;
    },
    async set() {},
    async getVersion() {
      return "1";
    },
    async bumpVersion() {},
  };
}

export async function getOrSetCache<T>(
  cache: CacheStore,
  namespace: string,
  resource: string,
  params: Record<string, string | number | boolean | undefined>,
  ttlSeconds: number,
  loader: () => Promise<T>,
): Promise<T> {
  let cacheKey: string | undefined;
  try {
    const version = await cache.getVersion(namespace);
    cacheKey = buildCacheKey(namespace, version, resource, params);
    const cached = await cache.get<T>(cacheKey);
    if (cached !== null) {
      return cached;
    }
  } catch (error) {
    logger.warn(
      {
        namespace,
        resource,
        errorType: error instanceof Error ? error.name : typeof error,
      },
      "Cache read failed; falling back to database",
    );
  }

  const fresh = await loader();

  if (cacheKey !== undefined) {
    try {
      await cache.set(cacheKey, fresh, ttlSeconds);
    } catch (error) {
      logger.warn(
        {
          namespace,
          resource,
          errorType: error instanceof Error ? error.name : typeof error,
        },
        "Cache write failed; continuing without caching",
      );
    }
  }

  return fresh;
}

export async function invalidateCacheNamespace(
  cache: CacheStore,
  namespace: string,
): Promise<void> {
  try {
    await cache.bumpVersion(namespace);
  } catch (error) {
    logger.warn(
      {
        namespace,
        errorType: error instanceof Error ? error.name : typeof error,
      },
      "Cache invalidation failed",
    );
  }
}

export const defaultCacheStore: CacheStore =
  env.UPSTASH_REDIS_REST_URL && env.UPSTASH_REDIS_REST_TOKEN
    ? createUpstashCacheStore(
        new Redis({
          url: env.UPSTASH_REDIS_REST_URL,
          token: env.UPSTASH_REDIS_REST_TOKEN,
        }),
      )
    : createNoopCacheStore();
