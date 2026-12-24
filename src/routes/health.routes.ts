import { Router } from "express";
import { isDatabaseConfigured } from "../config/database.js";
import { sendFailure, sendSuccess } from "../shared/utils/api-response.js";
import { httpStatus } from "../shared/utils/http.js";

export const healthRoutes: ReturnType<typeof Router> = Router();

healthRoutes.get("/health", (_request, response) => {
  sendSuccess(response, "Service is healthy.", {
    status: "ok",
    service: "fieldora-backend",
    timestamp: new Date().toISOString(),
    uptimeSeconds: Math.floor(process.uptime()),
  });
});

healthRoutes.get("/ready", (_request, response) => {
  const databaseConfigured = isDatabaseConfigured();

  if (!databaseConfigured) {
    sendFailure(response, httpStatus.serviceUnavailable, "Service configuration is incomplete.", [
      { field: "DATABASE_URL", message: "Database configuration is missing." },
    ]);
    return;
  }

  sendSuccess(response, "Service configuration is ready.", {
    status: "configured",
    checks: {
      applicationConfiguration: "valid",
      database: {
        configuration: "configured",
        connectivity: "not_checked",
      },
    },
    timestamp: new Date().toISOString(),
  });
});
