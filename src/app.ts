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
