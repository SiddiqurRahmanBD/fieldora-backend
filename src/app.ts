import cookieParser from "cookie-parser";
import cors from "cors";
import express from "express";
import * as helmetModule from "helmet";
import { env, normalizeHttpOrigin } from "./config/env.js";
import { logger } from "./lib/logger.js";
import { errorHandler } from "./middleware/error-handler.js";
import { notFoundHandler } from "./middleware/not-found.js";
import {
  clientIpKey,
  createRateLimitMiddleware,
  rateLimitPolicies,
  rateLimitStore,
} from "./middleware/rate-limit.js";
import { requestIdMiddleware } from "./middleware/request-id.js";
import { stripeWebhookRoutes } from "./modules/payments/stripe-webhook.routes.js";
import { apiV1Routes } from "./routes/index.js";
import { openApiRoutes } from "./routes/openapi.routes.js";
import { AppError } from "./shared/errors/app-error.js";
import { sendSuccess } from "./shared/utils/api-response.js";
import { httpStatus } from "./shared/utils/http.js";

export const app: ReturnType<typeof express> = express();
export default app;

app.disable("x-powered-by");
app.use(requestIdMiddleware);
app.use((request, response, next) => {
  const startedAt = process.hrtime.bigint();
  response.on("finish", () => {
    logger.info(
      {
        requestId: request.requestId,
        method: request.method,
        path: request.path,
        statusCode: response.statusCode,
        durationMs: Number(process.hrtime.bigint() - startedAt) / 1_000_000,
      },
      "HTTP request",
    );
  });
  next();
});

const helmet = helmetModule.default;
app.use(helmet());
app.use(
  cors({
    credentials: true,
    origin(origin, callback) {
      if (!origin) {
        callback(null, true);
        return;
      }

      let normalizedOrigin: string;
      try {
        normalizedOrigin = normalizeHttpOrigin(origin);
      } catch {
        callback(new AppError("Origin is not allowed by CORS.", 403, "CORS_ORIGIN_DENIED"));
        return;
      }

      if (env.CLIENT_ORIGINS.includes(normalizedOrigin)) {
        callback(null, true);
        return;
      }

      callback(new AppError("Origin is not allowed by CORS.", 403, "CORS_ORIGIN_DENIED"));
    },
  }),
);
app.use("/api/v1/payments/stripe/webhook", stripeWebhookRoutes);
const generalApiRateLimit = createRateLimitMiddleware(
  rateLimitStore,
  rateLimitPolicies.general,
  clientIpKey,
);
app.use("/api/v1", (request, response, next) => {
  if (request.path === "/health" || request.path === "/ready") {
    next();
    return;
  }
  generalApiRateLimit(request, response, next);
});
app.use(express.json({ limit: "1mb" }));
app.use(cookieParser());

function renderStatusPage(nodeEnv: string): string {
  const safeEnv =
    nodeEnv === "production" || nodeEnv === "test" || nodeEnv === "development"
      ? nodeEnv
      : "development";

  return `<!DOCTYPE html>
<html lang="en">
<head>
  <meta charset="UTF-8" />
  <meta name="viewport" content="width=device-width, initial-scale=1.0" />
  <title>Fieldora API Server</title>
  <style>
    * { box-sizing: border-box; margin: 0; padding: 0; }
    body {
      min-height: 100vh;
      display: flex;
      align-items: center;
      justify-content: center;
      padding: 24px 16px;
      font-family: system-ui, -apple-system, BlinkMacSystemFont, "Segoe UI", Roboto, sans-serif;
      background: linear-gradient(135deg, #0f172a 0%, #1e3a8a 52%, #312e81 100%);
      color: #0f172a;
    }
    .card {
      width: 100%;
      max-width: 520px;
      background: #ffffff;
      border-radius: 18px;
      padding: 32px 28px;
      box-shadow: 0 24px 60px rgba(15, 23, 42, 0.35);
    }
    h1 {
      font-size: clamp(1.5rem, 4vw, 1.85rem);
      font-weight: 700;
      letter-spacing: -0.02em;
      color: #0f172a;
    }
    .status-banner {
      margin-top: 12px;
      display: inline-flex;
      align-items: center;
      gap: 8px;
      padding: 8px 14px;
      border-radius: 999px;
      background: #ecfdf5;
      color: #065f46;
      font-size: 0.92rem;
      font-weight: 600;
    }
    .dot {
      width: 10px;
      height: 10px;
      border-radius: 50%;
      background: #10b981;
      box-shadow: 0 0 0 4px rgba(16, 185, 129, 0.2);
      flex-shrink: 0;
    }
    ul {
      list-style: none;
      margin-top: 24px;
      border-top: 1px solid #e2e8f0;
    }
    li {
      display: flex;
      justify-content: space-between;
      align-items: center;
      gap: 12px;
      padding: 12px 0;
      border-bottom: 1px solid #f1f5f9;
      font-size: 0.92rem;
    }
    .label { color: #64748b; font-weight: 500; }
    .value { color: #0f172a; font-weight: 600; text-align: right; word-break: break-word; }
    code {
      font-family: ui-monospace, SFMono-Regular, Menlo, Monaco, Consolas, monospace;
      font-size: 0.84rem;
      background: #eef2ff;
      color: #3730a3;
      padding: 2px 8px;
      border-radius: 6px;
    }
    a { text-decoration: none; }
    a:hover code { background: #e0e7ff; }
    footer {
      margin-top: 22px;
      text-align: center;
      font-size: 0.8rem;
      color: #64748b;
    }
    @media (max-width: 420px) {
      .card { padding: 24px 18px; }
      li { flex-direction: column; align-items: flex-start; gap: 4px; }
      .value { text-align: left; }
    }
  </style>
</head>
<body>
  <main class="card">
    <h1>Fieldora API Server</h1>
    <div class="status-banner" role="status">
      <span class="dot" aria-hidden="true"></span>
      <span>Server is running successfully!</span>
    </div>
    <ul>
      <li><span class="label">Application</span><span class="value">Fieldora Backend</span></li>
      <li><span class="label">Status</span><span class="value">Online</span></li>
      <li><span class="label">Environment</span><span class="value">${safeEnv}</span></li>
      <li><span class="label">API Version</span><span class="value">v1</span></li>
      <li><span class="label">API Base Path</span><span class="value"><code>/api/v1</code></span></li>
      <li><span class="label">Health Endpoint</span><span class="value"><a href="/health"><code>/health</code></a></span></li>
      <li><span class="label">Readiness Endpoint</span><span class="value"><a href="/api/v1/ready"><code>/api/v1/ready</code></a></span></li>
    </ul>
    <footer>Powered by Fieldora — Field Service Management System</footer>
  </main>
</body>
</html>`;
}

app.get("/", (_request, response) => {
  response.status(httpStatus.ok).type("html").send(renderStatusPage(env.NODE_ENV));
});

app.get("/health", (_request, response) => {
  sendSuccess(
    response,
    "Service is healthy.",
    {
      status: "ok",
      service: "fieldora-backend",
      timestamp: new Date().toISOString(),
      uptimeSeconds: Math.floor(process.uptime()),
    },
    httpStatus.ok,
  );
});

app.use("/api/v1", apiV1Routes);
app.use(openApiRoutes);
app.use(notFoundHandler);
app.use(errorHandler);
