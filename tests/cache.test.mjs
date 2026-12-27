import assert from "node:assert/strict";
import { test } from "node:test";
import {
  buildCacheKey,
  cacheNamespaces,
  createInMemoryCacheStore,
  createUpstashCacheStore,
  getOrSetCache,
  invalidateCacheNamespace,
} from "../dist/lib/cache.js";
import { createServiceManagementService } from "../dist/modules/services/service.service.js";

test("cache hit, cache miss, TTL expiration, and data isolation", async () => {
  let clock = 1_000;
  const cache = createInMemoryCacheStore(() => clock);
  let loads = 0;

  const first = await getOrSetCache(
    cache,
    cacheNamespaces.catalog,
    "services",
    { page: 1, pageSize: 10 },
    60,
    async () => {
      loads += 1;
      return { items: ["ac-tune-up"] };
    },
  );
  const second = await getOrSetCache(
    cache,
    cacheNamespaces.catalog,
    "services",
    { pageSize: 10, page: 1 },
    60,
    async () => {
      loads += 1;
      return { items: ["should-not-load"] };
    },
  );
  // Different params must isolate cache entries.
  const other = await getOrSetCache(
    cache,
    cacheNamespaces.catalog,
    "services",
    { page: 2, pageSize: 10 },
    60,
    async () => {
      loads += 1;
      return { items: ["plumbing"] };
    },
  );

  assert.deepEqual(first, { items: ["ac-tune-up"] });
  assert.deepEqual(second, { items: ["ac-tune-up"] });
  assert.deepEqual(other, { items: ["plumbing"] });
  assert.equal(loads, 2);

  // Advance clock past TTL -> must expire and reload.
  clock += 61_000;
  const refreshed = await getOrSetCache(
    cache,
    cacheNamespaces.catalog,
    "services",
    { page: 1, pageSize: 10 },
    60,
    async () => {
      loads += 1;
      return { items: ["refreshed"] };
    },
  );
  assert.deepEqual(refreshed, { items: ["refreshed"] });
  assert.equal(loads, 3);
});

test("cache invalidation bumps namespace version and reloads fresh data", async () => {
  const cache = createInMemoryCacheStore();
  let loads = 0;

  const first = await getOrSetCache(
    cache,
    cacheNamespaces.catalog,
    "categories",
    { page: 1 },
    300,
    async () => {
      loads += 1;
      return ["HVAC"];
    },
  );
  assert.deepEqual(first, ["HVAC"]);

  await invalidateCacheNamespace(cache, cacheNamespaces.catalog);

  const second = await getOrSetCache(
    cache,
    cacheNamespaces.catalog,
    "categories",
    { page: 1 },
    300,
    async () => {
      loads += 1;
      return ["HVAC", "Plumbing"];
    },
  );
  assert.deepEqual(second, ["HVAC", "Plumbing"]);
  assert.equal(loads, 2);
});

test("Redis failures fall back gracefully to loader without throwing", async () => {
  const failingCache = {
    async get() {
      throw new Error("redis down");
    },
    async set() {
      throw new Error("redis down");
    },
    async getVersion() {
      throw new Error("redis down");
    },
    async bumpVersion() {
      throw new Error("redis down");
    },
  };

  const result = await getOrSetCache(
    failingCache,
    cacheNamespaces.catalog,
    "services",
    { page: 1 },
    60,
    async () => ({ items: ["db-fallback"] }),
  );
  assert.deepEqual(result, { items: ["db-fallback"] });
  await assert.doesNotReject(() => invalidateCacheNamespace(failingCache, cacheNamespaces.catalog));
});

test("Upstash cache store adapter delegates get, set with ex, and incr", async () => {
  const store = new Map();
  let lastSetOptions;
  const fakeRedis = {
    async get(key) {
      return store.get(key) ?? null;
    },
    async set(key, value, options) {
      lastSetOptions = options;
      store.set(key, value);
    },
    async incr(key) {
      const next = Number(store.get(key) ?? 1) + 1;
      store.set(key, next);
      return next;
    },
  };

  const cache = createUpstashCacheStore(fakeRedis);
  assert.equal(await cache.getVersion(cacheNamespaces.catalog), "1");
  await cache.set("k1", { ok: true }, 120);
  assert.deepEqual(lastSetOptions, { ex: 120 });
  assert.deepEqual(await cache.get("k1"), { ok: true });
  await cache.bumpVersion(cacheNamespaces.catalog);
  assert.equal(await cache.getVersion(cacheNamespaces.catalog), "2");
});

test("service catalog caches public discovery reads and invalidates on admin mutations", async () => {
  const cache = createInMemoryCacheStore();
  let categoryReads = 0;
  let categories = [{ id: "c1", name: "HVAC", slug: "hvac", description: null }];

  const prisma = {
    serviceCategory: {
      async findMany() {
        categoryReads += 1;
        return categories;
      },
      async count() {
        return categories.length;
      },
      async findFirst() {
        return null;
      },
      async create(args) {
        const created = { id: "c2", ...args.data };
        categories = [...categories, created];
        return created;
      },
    },
    service: {},
    serviceRequest: {},
    workOrder: {},
    $transaction: async (cb) => cb(prisma),
  };

  const service = createServiceManagementService({
    getPrismaClient: () => prisma,
    cache,
  });

  const query = { page: 1, pageSize: 20, sortBy: "name", sortOrder: "asc" };
  const first = await service.listDiscoveryCategories(query);
  const second = await service.listDiscoveryCategories(query);
  assert.equal(first.totalItems, 1);
  assert.equal(second.totalItems, 1);
  assert.equal(categoryReads, 1);

  await service.createCategory({ name: "Plumbing", slug: "plumbing", isActive: true });
  const afterMutation = await service.listDiscoveryCategories(query);
  assert.equal(afterMutation.totalItems, 2);
  assert.equal(categoryReads, 2);
});

test("buildCacheKey produces deterministic sorted keys", () => {
  const a = buildCacheKey("ns", "3", "services", { b: 2, a: "hello world", c: undefined });
  const b = buildCacheKey("ns", "3", "services", { a: "hello world", b: 2 });
  assert.equal(a, b);
  assert.equal(a, "ns:v3:services:a=hello%20world&b=2");
});
