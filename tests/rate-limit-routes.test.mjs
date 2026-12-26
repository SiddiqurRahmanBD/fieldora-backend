import assert from "node:assert/strict";
import { createServer } from "node:http";
import { test } from "node:test";
import cookieParser from "cookie-parser";
import express from "express";
import { logger } from "../dist/lib/logger.js";
import { errorHandler } from "../dist/middleware/error-handler.js";
import {
  clientIpKey,
  createInMemoryRateLimitStore,
  createRateLimitMiddleware,
  rateLimitPolicies,
} from "../dist/middleware/rate-limit.js";
import { createAuthRoutes } from "../dist/modules/auth/auth.routes.js";
import { createUserRoutes } from "../dist/modules/users/user.routes.js";
import { AppError } from "../dist/shared/errors/app-error.js";

logger.level = "silent";

async function withServer(app, callback) {
  const server = createServer(app);
  await new Promise((resolve, reject) => {
    server.once("error", reject);
    server.listen(0, "127.0.0.1", resolve);
  });
  const address = server.address();
  assert.ok(address && typeof address === "object");
  try {
    await callback(`http://127.0.0.1:${address.port}`);
  } finally {
    await new Promise((resolve, reject) =>
      server.close((error) => (error ? reject(error) : resolve())),
    );
  }
}

function authMiddleware(request, _response, next) {
  if (request.get("authorization") !== "Bearer test-authenticated") {
    next(new AppError("Authentication is required.", 401, "AUTHENTICATION_REQUIRED"));
    return;
  }
  request.authenticatedUser = {
    id: "verified-user-417",
    email: "private@example.com",
    firstName: "Test",
    lastName: "User",
    role: "CUSTOMER",
  };
  next();
}

function apiHarness({ includeGeneral = false, authenticate = authMiddleware } = {}) {
  const app = express();
  const store = createInMemoryRateLimitStore();
  app.use(express.json());
  app.use(cookieParser());
  if (includeGeneral) {
    app.use("/api/v1", createRateLimitMiddleware(store, rateLimitPolicies.general, clientIpKey));
  }
  app.use("/api/v1/auth", createAuthRoutes({ store, authenticateMiddleware: authenticate }));
  app.use("/api/v1/users", createUserRoutes({ store, authenticateMiddleware: authenticate }));
  app.get("/api/v1/probe", (_request, response) => response.sendStatus(204));
  app.use(errorHandler);
  return app;
}

async function postJson(origin, path, body, authorization) {
  return fetch(`${origin}${path}`, {
    method: "POST",
    headers: {
      "content-type": "application/json",
      ...(authorization ? { authorization } : {}),
    },
    body: JSON.stringify(body),
  });
}

async function assertLimitEnvelope(response, retryWindowSeconds) {
  assert.equal(response.status, 429);
  const retryAfter = response.headers.get("retry-after");
  assert.match(retryAfter ?? "", /^\d+$/);
  assert.ok(Number(retryAfter) >= 1 && Number(retryAfter) <= retryWindowSeconds);
  assert.deepEqual(await response.json(), {
    success: false,
    message: "Too many requests. Please try again later.",
    errors: [
      {
        code: "RATE_LIMIT_EXCEEDED",
        message: "Too many requests. Please try again later.",
      },
    ],
  });
}

test("actual login, registration, Google login, and refresh routes enforce their IP policies", async () => {
  await withServer(apiHarness(), async (origin) => {
    const cases = [
      ["/api/v1/auth/login", 10, 900, {}],
      ["/api/v1/auth/register", 5, 3600, {}],
      ["/api/v1/auth/google", 10, 900, {}],
      ["/api/v1/auth/refresh", 30, 900, {}],
    ];
    for (const [path, limit, windowSeconds, body] of cases) {
      for (let index = 0; index < limit; index += 1) {
        const result = await postJson(origin, path, body);
        assert.notEqual(result.status, 429, `${path} blocked before its configured limit`);
      }
      await assertLimitEnvelope(await postJson(origin, path, body), windowSeconds);
    }
  });
});

test("password change and Google linking apply user/IP limits after authentication", async () => {
  await withServer(apiHarness(), async (origin) => {
    for (const path of ["/api/v1/users/change-password", "/api/v1/auth/google/link"]) {
      for (let index = 0; index < 6; index += 1) {
        const unauthenticated = await postJson(origin, path, {});
        assert.equal(unauthenticated.status, 401);
      }
      for (let index = 0; index < 5; index += 1) {
        const authenticated = await postJson(origin, path, {}, "Bearer test-authenticated");
        assert.equal(authenticated.status, 400);
      }
      await assertLimitEnvelope(await postJson(origin, path, {}, "Bearer test-authenticated"), 900);
    }
  });
});

test("general API and endpoint-specific counters remain independent", async () => {
  await withServer(apiHarness({ includeGeneral: true }), async (origin) => {
    for (let index = 0; index < rateLimitPolicies.login.limit; index += 1) {
      const response = await postJson(origin, "/api/v1/auth/login", {});
      assert.notEqual(response.status, 429);
    }
    await assertLimitEnvelope(await postJson(origin, "/api/v1/auth/login", {}), 900);
    assert.equal((await fetch(`${origin}/api/v1/probe`)).status, 204);
  });
});
