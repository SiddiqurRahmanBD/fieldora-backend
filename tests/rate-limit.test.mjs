import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import { test } from "node:test";
import { validateEnvironmentConfiguration } from "../dist/config/env.js";
import {
  clientIpKey,
  createInMemoryRateLimitStore,
  createRateLimitKeyDeriver,
  createRateLimitMiddleware,
  createRateLimitStore,
  createThrottledStoreFailureReporter,
  createUpstashRateLimitStore,
  rateLimitPolicies,
  resolveClientIp,
  resolveDemoLoginRateLimitPolicy,
  resolveRequiredClientIp,
  userAndIpKey,
} from "../dist/middleware/rate-limit.js";

const TEST_HMAC_SECRET = Buffer.alloc(32, 7).toString("base64url");

test("the checked-in environment example validates unchanged for local development", async () => {
  const example = await readFile(new URL("../.env.example", import.meta.url), "utf8");
  const input = Object.fromEntries(
    example
      .split(/\r?\n/)
      .filter((line) => /^[A-Za-z_][A-Za-z0-9_]*=/.test(line))
      .map((line) => {
        const separator = line.indexOf("=");
        return [line.slice(0, separator), line.slice(separator + 1)];
      }),
  );

  const configuration = validateEnvironmentConfiguration(input);
  assert.equal(configuration.NODE_ENV, "development");
  assert.equal(configuration.DATABASE_URL, undefined);
  assert.equal(configuration.JWT_ACCESS_SECRET, undefined);
  assert.equal(configuration.JWT_REFRESH_SECRET, undefined);
  assert.equal(configuration.GOOGLE_CLIENT_ID, undefined);
  assert.equal(configuration.STRIPE_SECRET_KEY, undefined);
  assert.equal(configuration.STRIPE_WEBHOOK_SECRET, undefined);
  assert.equal(configuration.STRIPE_SUCCESS_URL, undefined);
  assert.equal(configuration.STRIPE_CANCEL_URL, undefined);
  assert.equal(configuration.CLOUDINARY_CLOUD_NAME, undefined);
  assert.equal(configuration.CLOUDINARY_API_KEY, undefined);
  assert.equal(configuration.CLOUDINARY_API_SECRET, undefined);
  assert.equal(configuration.UPSTASH_REDIS_REST_URL, undefined);
  assert.equal(configuration.UPSTASH_REDIS_REST_TOKEN, undefined);
  assert.equal(configuration.RATE_LIMIT_HMAC_SECRET, undefined);
});

function request(overrides = {}) {
  return {
    headers: {},
    socket: { remoteAddress: "192.0.2.10" },
    authenticatedUser: undefined,
    ...overrides,
  };
}

function response() {
  return {
    statusCode: 200,
    headers: {},
    body: undefined,
    status(code) {
      this.statusCode = code;
      return this;
    },
    setHeader(name, value) {
      this.headers[name.toLowerCase()] = value;
    },
    json(body) {
      this.body = body;
      return this;
    },
  };
}

function invoke(middleware, req = request()) {
  const res = response();
  let nextCalled = false;
  return Promise.resolve(
    middleware(req, res, (error) => {
      assert.equal(error, undefined);
      nextCalled = true;
    }),
  ).then(() => ({ res, nextCalled }));
}

test("configured limit allows requests up to the limit and returns standard 429 after", async () => {
  const store = createInMemoryRateLimitStore();
  const policy = { name: "test-login", limit: 2, windowMs: 60_000 };
  const middleware = createRateLimitMiddleware(store, policy, () => "ip:192.0.2.10");

  assert.equal((await invoke(middleware)).nextCalled, true);
  assert.equal((await invoke(middleware)).nextCalled, true);
  const { res, nextCalled } = await invoke(middleware);
  assert.equal(nextCalled, false);
  assert.equal(res.statusCode, 429);
  assert.equal(res.headers["retry-after"] > 0, true);
  assert.deepEqual(res.body, {
    success: false,
    message: "Too many requests. Please try again later.",
    errors: [
      {
        code: "RATE_LIMIT_EXCEEDED",
        message: "Too many requests. Please try again later.",
      },
    ],
  });
});

test("demoLogin policy uses relaxed limit only in development and strict limit in production/test", () => {
  assert.deepEqual(resolveDemoLoginRateLimitPolicy("development"), {
    name: "demo-login",
    limit: 60,
    windowMs: 15 * 60_000,
  });
  assert.deepEqual(resolveDemoLoginRateLimitPolicy("test"), {
    name: "demo-login",
    limit: 10,
    windowMs: 15 * 60_000,
  });
  assert.deepEqual(resolveDemoLoginRateLimitPolicy("production"), {
    name: "demo-login",
    limit: 10,
    windowMs: 15 * 60_000,
  });
});

test("endpoint policy buckets are separate for the same IP", async () => {
  const store = createInMemoryRateLimitStore();
  const first = createRateLimitMiddleware(
    store,
    { name: "login", limit: 1, windowMs: 60_000 },
    () => "ip",
  );
  const second = createRateLimitMiddleware(
    store,
    { name: "registration", limit: 1, windowMs: 60_000 },
    () => "ip",
  );
  assert.equal((await invoke(first)).nextCalled, true);
  assert.equal((await invoke(first)).res.statusCode, 429);
  assert.equal((await invoke(second)).nextCalled, true);
});

test("initial endpoint policies match the documented production defaults", () => {
  assert.deepEqual(
    Object.fromEntries(
      Object.entries(rateLimitPolicies).map(([name, policy]) => [
        name,
        [policy.limit, policy.windowMs],
      ]),
    ),
    {
      login: [10, 15 * 60_000],
      demoLogin: [10, 15 * 60_000],
      registration: [5, 60 * 60_000],
      googleLogin: [10, 15 * 60_000],
      refresh: [30, 15 * 60_000],
      passwordChange: [5, 15 * 60_000],
      googleLink: [5, 15 * 60_000],
      general: [300, 15 * 60_000],
    },
  );
});

test("IP keys use only a valid Vercel address and ignore forwarding headers locally", () => {
  assert.equal(
    resolveClientIp(request({ headers: { "x-forwarded-for": "203.0.113.9, 198.51.100.4" } }), {
      trustedProxy: "vercel",
      vercelRuntime: true,
    }),
    "203.0.113.9",
  );
  assert.equal(
    resolveClientIp(request({ headers: { "x-forwarded-for": "2001:db8::1" } }), {
      trustedProxy: "vercel",
      vercelRuntime: true,
    }),
    "2001:db8::1",
  );
  assert.equal(
    resolveClientIp(request({ headers: { "x-forwarded-for": "attacker-value, 203.0.113.3" } }), {
      trustedProxy: "vercel",
      vercelRuntime: true,
    }),
    "unknown",
  );
  assert.equal(
    resolveClientIp(request({ headers: { "x-forwarded-for": "198.51.100.55" } }), {
      trustedProxy: "direct",
      vercelRuntime: true,
    }),
    "192.0.2.10",
  );
  assert.equal(
    resolveClientIp(request({ headers: { "x-forwarded-for": "198.51.100.55" } }), {
      trustedProxy: "vercel",
      vercelRuntime: false,
    }),
    "192.0.2.10",
  );
  assert.equal(
    resolveClientIp(request({ headers: {} }), {
      trustedProxy: "vercel",
      vercelRuntime: true,
    }),
    "unknown",
  );
  assert.equal(
    resolveClientIp(
      request({
        headers: {
          "x-forwarded-for": "203.0.113.9",
          "x-real-ip": "203.0.113.10",
          "x-vercel-forwarded-for": "203.0.113.11",
        },
      }),
      { trustedProxy: "vercel", vercelRuntime: true },
    ),
    "203.0.113.9",
  );
  assert.equal(
    resolveClientIp(request({ headers: { "x-forwarded-for": "," } }), {
      trustedProxy: "vercel",
      vercelRuntime: true,
    }),
    "unknown",
  );
});

test("user-based keys combine only the verified user ID and resolved IP", () => {
  const req = request({
    authenticatedUser: { id: "user-123", email: "private@example.com" },
    headers: { "x-forwarded-for": "spoofed" },
  });
  const derivedUserKey = userAndIpKey(req);
  const derivedIpKey = clientIpKey(req);
  assert.match(derivedUserKey, /^user-ip:[a-f0-9]{64}$/);
  assert.match(derivedIpKey, /^ip:[a-f0-9]{64}$/);
  assert.doesNotMatch(derivedUserKey, /user-123|192\.0\.2\.10/);
  assert.doesNotMatch(derivedIpKey, /192\.0\.2\.10/);
  assert.doesNotMatch(userAndIpKey(req), /private@example\.com/);
});

test("HMAC identifiers are stable, distinct, and isolate user and IP pairs", () => {
  const derive = createRateLimitKeyDeriver(TEST_HMAC_SECRET);
  assert.equal(derive.forIp("192.0.2.10"), derive.forIp("192.0.2.10"));
  assert.notEqual(derive.forIp("192.0.2.10"), derive.forIp("192.0.2.11"));
  assert.notEqual(
    derive.forUserAndIp("user-a", "192.0.2.10"),
    derive.forUserAndIp("user-b", "192.0.2.10"),
  );
  assert.notEqual(
    derive.forUserAndIp("user-a", "192.0.2.10"),
    derive.forUserAndIp("user-a", "192.0.2.11"),
  );
  assert.doesNotMatch(derive.forUserAndIp("user-a", "192.0.2.10"), /user-a|192\.0\.2\.10/);
});

test("production requires both Upstash settings and never creates an in-memory fallback", () => {
  assert.throws(
    () => validateEnvironmentConfiguration({ NODE_ENV: "production" }),
    /UPSTASH_REDIS_REST_URL/,
  );
  assert.throws(
    () =>
      validateEnvironmentConfiguration({
        NODE_ENV: "production",
        UPSTASH_REDIS_REST_URL: "https://example.upstash.io",
        UPSTASH_REDIS_REST_TOKEN: "test-upstash-token",
      }),
    /RATE_LIMIT_HMAC_SECRET/,
  );
  assert.throws(() => createRateLimitStore({ nodeEnv: "production" }), /requires Upstash Redis/);
  assert.doesNotThrow(() => createRateLimitStore({ nodeEnv: "test" }));
  assert.doesNotThrow(() => validateEnvironmentConfiguration({ NODE_ENV: "test" }));
  assert.throws(
    () => createRateLimitStore({ nodeEnv: "test", sharedStoreRequired: true }),
    /requires Upstash Redis/,
  );
});

test("production and Vercel production require HTTPS Redis and a dedicated Base64URL secret", () => {
  const base = {
    NODE_ENV: "production",
    UPSTASH_REDIS_REST_TOKEN: Buffer.alloc(32, 6).toString("base64url"),
    RATE_LIMIT_HMAC_SECRET: TEST_HMAC_SECRET,
    JWT_ACCESS_SECRET: "synthetic-access-secret-with-32-or-more-characters",
    JWT_REFRESH_SECRET: "synthetic-refresh-secret-with-32-or-more-characters",
  };
  assert.equal(
    validateEnvironmentConfiguration({
      ...base,
      UPSTASH_REDIS_REST_URL: "https://example.upstash.io",
    }).UPSTASH_REDIS_REST_URL,
    "https://example.upstash.io",
  );
  assert.throws(
    () =>
      validateEnvironmentConfiguration({
        ...base,
        UPSTASH_REDIS_REST_URL: "http://example.upstash.io",
      }),
    /HTTPS Upstash URL/,
  );
  assert.throws(
    () =>
      validateEnvironmentConfiguration({
        ...base,
        UPSTASH_REDIS_REST_URL: "https://example.upstash.io",
        RATE_LIMIT_HMAC_SECRET: Buffer.alloc(31, 7).toString("base64url"),
      }),
    /RATE_LIMIT_HMAC_SECRET/,
  );
  assert.throws(
    () =>
      validateEnvironmentConfiguration({
        ...base,
        UPSTASH_REDIS_REST_URL: "https://example.upstash.io",
        RATE_LIMIT_HMAC_SECRET: base.UPSTASH_REDIS_REST_TOKEN,
      }),
    /separate from integration credentials/,
  );
  assert.equal(
    validateEnvironmentConfiguration({
      NODE_ENV: "development",
      UPSTASH_REDIS_REST_URL: "http://localhost:8079",
      UPSTASH_REDIS_REST_TOKEN: "development-token",
    }).UPSTASH_REDIS_REST_URL,
    "http://localhost:8079",
  );
  assert.throws(
    () =>
      validateEnvironmentConfiguration({
        NODE_ENV: "test",
        VERCEL: "1",
        VERCEL_ENV: "production",
      }),
    /UPSTASH_REDIS_REST_URL/,
  );
  assert.throws(
    () =>
      validateEnvironmentConfiguration({
        VERCEL: "1",
        VERCEL_ENV: "production",
      }),
    /UPSTASH_REDIS_REST_URL/,
  );
  assert.throws(
    () =>
      validateEnvironmentConfiguration({
        NODE_ENV: "development",
        VERCEL: "1",
        VERCEL_ENV: "preview",
      }),
    /UPSTASH_REDIS_REST_URL/,
  );
  assert.throws(
    () =>
      validateEnvironmentConfiguration({
        NODE_ENV: "development",
        VERCEL_ENV: "production",
        UPSTASH_REDIS_REST_URL: "https://example.upstash.io",
        UPSTASH_REDIS_REST_TOKEN: "test-upstash-token-not-a-credential",
      }),
    /RATE_LIMIT_HMAC_SECRET/,
  );
  assert.doesNotThrow(() =>
    validateEnvironmentConfiguration({
      NODE_ENV: "test",
      VERCEL: "1",
      VERCEL_ENV: "production",
      UPSTASH_REDIS_REST_URL: "https://example.upstash.io",
      UPSTASH_REDIS_REST_TOKEN: "test-upstash-token-not-a-credential",
      RATE_LIMIT_HMAC_SECRET: TEST_HMAC_SECRET,
      JWT_ACCESS_SECRET: "synthetic-access-secret-with-32-or-more-characters",
      JWT_REFRESH_SECRET: "synthetic-refresh-secret-with-32-or-more-characters",
    }),
  );
  assert.throws(
    () =>
      validateEnvironmentConfiguration({
        NODE_ENV: "test",
        VERCEL: "1",
        // Missing VERCEL_ENV is treated as an unknown hosted deployment and fails closed.
      }),
    /UPSTASH_REDIS_REST_URL/,
  );
  assert.throws(
    () =>
      validateEnvironmentConfiguration({
        NODE_ENV: "test",
        VERCEL: "1",
        VERCEL_ENV: "production",
        UPSTASH_REDIS_REST_URL: "https://example.upstash.io",
        UPSTASH_REDIS_REST_TOKEN: "test-upstash-token-not-a-credential",
        RATE_LIMIT_HMAC_SECRET: "this-is-not-valid-base64url!",
      }),
    /RATE_LIMIT_HMAC_SECRET/,
  );
});

test("Vercel proxy mode requires runtime and deployment indicators", () => {
  assert.equal(
    validateEnvironmentConfiguration({
      NODE_ENV: "test",
      VERCEL: "1",
      VERCEL_ENV: "development",
    }).RATE_LIMIT_TRUSTED_PROXY,
    "direct",
  );
  assert.throws(
    () =>
      validateEnvironmentConfiguration({
        NODE_ENV: "test",
        RATE_LIMIT_TRUSTED_PROXY: "vercel",
      }),
    /VERCEL=1 and a VERCEL_ENV deployment classification/,
  );
  assert.throws(
    () =>
      validateEnvironmentConfiguration({
        NODE_ENV: "test",
        RATE_LIMIT_TRUSTED_PROXY: "vercel",
        VERCEL: "true",
        VERCEL_ENV: "production",
      }),
    /VERCEL=1 and a VERCEL_ENV deployment classification/,
  );
  assert.throws(
    () =>
      validateEnvironmentConfiguration({
        NODE_ENV: "test",
        RATE_LIMIT_TRUSTED_PROXY: "vercel",
        VERCEL: "1",
        VERCEL_ENV: "invalid",
      }),
    /Invalid environment configuration: VERCEL_ENV/,
  );
  assert.equal(
    validateEnvironmentConfiguration({
      NODE_ENV: "test",
      RATE_LIMIT_TRUSTED_PROXY: "vercel",
      VERCEL: "1",
      VERCEL_ENV: "development",
    }).RATE_LIMIT_TRUSTED_PROXY,
    "vercel",
  );
  assert.equal(
    validateEnvironmentConfiguration({
      NODE_ENV: "test",
      RATE_LIMIT_TRUSTED_PROXY: "vercel",
      VERCEL: "1",
      VERCEL_ENV: "preview",
      UPSTASH_REDIS_REST_URL: "https://example.upstash.io",
      UPSTASH_REDIS_REST_TOKEN: "test-upstash-token-not-a-credential",
      RATE_LIMIT_HMAC_SECRET: TEST_HMAC_SECRET,
      JWT_ACCESS_SECRET: "synthetic-access-secret-with-32-or-more-characters",
      JWT_REFRESH_SECRET: "synthetic-refresh-secret-with-32-or-more-characters",
    }).RATE_LIMIT_TRUSTED_PROXY,
    "vercel",
  );
});

test("missing or malformed trusted-proxy IP fails with an isolated generic 503", async () => {
  for (const headers of [{}, { "x-forwarded-for": "spoofed, 203.0.113.4" }]) {
    const requestWithMissingIp = request({ headers });
    assert.throws(
      () =>
        resolveRequiredClientIp(requestWithMissingIp, {
          trustedProxy: "vercel",
          vercelRuntime: true,
        }),
      /Client IP is unavailable/,
    );
    let diagnostics = 0;
    const middleware = createRateLimitMiddleware(
      {
        async limit() {
          throw new Error("store must not run");
        },
      },
      rateLimitPolicies.login,
      () =>
        resolveRequiredClientIp(requestWithMissingIp, {
          trustedProxy: "vercel",
          vercelRuntime: true,
        }),
      () => {
        diagnostics += 1;
      },
    );
    const { res, nextCalled } = await invoke(middleware, requestWithMissingIp);
    assert.equal(nextCalled, false);
    assert.equal(res.statusCode, 503);
    assert.equal(res.body.errors[0].code, "RATE_LIMIT_UNAVAILABLE");
    assert.equal(diagnostics, 0);
  }
});

test("Upstash adapter creates independent sliding-window limiters and preserves reset results", async () => {
  const configurations = [];
  const calls = [];
  const fakeRedis = {};
  const provider = {
    slidingWindow(limit, duration) {
      return { limit, duration };
    },
    createLimiter(configuration) {
      configurations.push(configuration);
      return {
        async limit(key) {
          calls.push({ prefix: configuration.prefix, key });
          if (key === "throw") throw new Error("mock redis failure");
          return key === "denied"
            ? { success: false, reset: 1_900_000_000_000 }
            : { success: true, reset: 1_900_000_000_123 };
        },
      };
    },
  };
  const store = createUpstashRateLimitStore(fakeRedis, provider);
  const login = await store.limit(rateLimitPolicies.login, "allowed");
  const loginDenied = await store.limit(rateLimitPolicies.login, "denied");
  const registration = await store.limit(rateLimitPolicies.registration, "allowed");

  assert.deepEqual(login, { success: true, reset: 1_900_000_000_123 });
  assert.deepEqual(loginDenied, { success: false, reset: 1_900_000_000_000 });
  assert.deepEqual(registration, { success: true, reset: 1_900_000_000_123 });
  assert.equal(configurations.length, 2);
  assert.deepEqual(
    configurations.map(({ limiter }) => limiter),
    [
      { limit: 10, duration: "900000 ms" },
      { limit: 5, duration: "3600000 ms" },
    ],
  );
  assert.deepEqual(
    configurations.map(({ prefix }) => prefix),
    ["fieldora:ratelimit:login", "fieldora:ratelimit:registration"],
  );
  assert.ok(
    configurations.every(({ redis, analytics }) => redis === fakeRedis && analytics === false),
  );
  assert.deepEqual(
    calls.map(({ prefix }) => prefix),
    ["fieldora:ratelimit:login", "fieldora:ratelimit:login", "fieldora:ratelimit:registration"],
  );
});

test("Upstash adapter exceptions reach generic safe 503 handling", async () => {
  const store = createUpstashRateLimitStore(
    {},
    {
      slidingWindow: () => ({}),
      createLimiter: () => ({
        async limit() {
          throw new Error("private Redis detail");
        },
      }),
    },
  );
  const middleware = createRateLimitMiddleware(
    store,
    rateLimitPolicies.login,
    () => "opaque-key",
    () => {},
  );
  const { res, nextCalled } = await invoke(middleware);
  assert.equal(nextCalled, false);
  assert.equal(res.statusCode, 503);
  assert.equal(res.body.errors[0].code, "RATE_LIMIT_UNAVAILABLE");
  assert.doesNotMatch(JSON.stringify(res.body), /private Redis detail/);
});

test("production Redis errors return a generic 503 without leaking internal details", async () => {
  const middleware = createRateLimitMiddleware(
    {
      async limit() {
        throw new Error("redis token secret and private detail");
      },
    },
    rateLimitPolicies.general,
    () => "private-ip",
    () => {},
  );
  const { res, nextCalled } = await invoke(middleware);
  assert.equal(nextCalled, false);
  assert.equal(res.statusCode, 503);
  assert.deepEqual(res.body, {
    success: false,
    message: "Service is temporarily unavailable.",
    errors: [
      {
        code: "RATE_LIMIT_UNAVAILABLE",
        message: "Service is temporarily unavailable.",
      },
    ],
  });
  assert.doesNotMatch(JSON.stringify(res.body), /redis token secret|private-ip/);
});

test("Retry-After is the exact rounded-up number of seconds until reset", async () => {
  const originalNow = Date.now;
  Date.now = () => 10_000;
  try {
    const middleware = createRateLimitMiddleware(
      {
        async limit() {
          return { success: false, reset: 14_001 };
        },
      },
      rateLimitPolicies.login,
      () => "opaque",
    );
    const { res } = await invoke(middleware);
    assert.equal(res.headers["retry-after"], "5");
  } finally {
    Date.now = originalNow;
  }
});

test("store failure diagnostics are sanitized and throttled by policy", async () => {
  const warnings = [];
  let currentTime = 1_000;
  const report = createThrottledStoreFailureReporter(
    (metadata) => warnings.push(metadata),
    () => currentTime,
    60_000,
  );
  const middleware = createRateLimitMiddleware(
    {
      async limit() {
        throw new Error("redis-url token private-ip user-id");
      },
    },
    rateLimitPolicies.login,
    () => "opaque-key",
    (metadata) => report(metadata),
  );
  await invoke(middleware, request({ requestId: "user@example.com" }));
  await invoke(middleware, request({ requestId: "user@example.com" }));
  assert.equal(warnings.length, 1);
  assert.deepEqual(warnings[0], {
    event: "rate_limit_store_unavailable",
    policy: "login",
  });
  currentTime += 60_000;
  await invoke(middleware, request({ requestId: "9e1a2307-43a2-4b68-8c18-aef594f2628b" }));
  assert.equal(warnings.length, 2);
  assert.deepEqual(warnings[1], {
    event: "rate_limit_store_unavailable",
    policy: "login",
  });
  assert.doesNotMatch(
    JSON.stringify(warnings),
    /redis-url|token|private-ip|user-id|opaque-key|user@example\.com|9e1a2307/,
  );
});

test("ordinary 429 responses do not emit store-failure diagnostics", async () => {
  let diagnosticCount = 0;
  const middleware = createRateLimitMiddleware(
    {
      async limit() {
        return { success: false, reset: Date.now() + 30_000 };
      },
    },
    rateLimitPolicies.login,
    () => "opaque-key",
    () => {
      diagnosticCount += 1;
    },
  );
  const { res } = await invoke(middleware);
  assert.equal(res.statusCode, 429);
  assert.equal(diagnosticCount, 0);
});
