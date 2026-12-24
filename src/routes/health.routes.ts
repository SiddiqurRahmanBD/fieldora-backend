import { Router } from "express";
import { isDatabaseConfigured } from "../config/database.js";
import { httpStatus } from "../shared/utils/http.js";

export const healthRoutes: ReturnType<typeof Router> = Router();

healthRoutes.get("/health", (_request, response) => {
  response.status(httpStatus.ok).json({
    status: "ok",
    service: "fieldora-backend",
    timestamp: new Date().toISOString(),
    uptimeSeconds: Math.floor(process.uptime()),
  });
});

healthRoutes.get("/ready", (_request, response) => {
  const databaseConfigured = isDatabaseConfigured();

  response.status(databaseConfigured ? httpStatus.ok : httpStatus.serviceUnavailable).json({
    status: databaseConfigured ? "configured" : "configuration_incomplete",
    checks: {
      applicationConfiguration: "valid",
      database: {
        configuration: databaseConfigured ? "configured" : "missing",
        connectivity: "not_checked",
      },
    },
    timestamp: new Date().toISOString(),
  });
});
