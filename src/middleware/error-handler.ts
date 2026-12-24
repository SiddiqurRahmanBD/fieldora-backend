import type { ErrorRequestHandler } from "express";
import { logger } from "../lib/logger.js";
import { AppError } from "../shared/errors/app-error.js";
import { httpStatus } from "../shared/utils/http.js";

export const errorHandler: ErrorRequestHandler = (error: unknown, request, response, _next) => {
  if (response.headersSent) {
    return;
  }

  const appError = error instanceof AppError ? error : undefined;
  const statusCode = appError?.statusCode ?? httpStatus.internalServerError;
  const code = appError?.code ?? "INTERNAL_SERVER_ERROR";
  const message = appError?.message ?? "An unexpected error occurred.";

  logger.error(
    {
      err: error,
      requestId: request.requestId,
      method: request.method,
      path: request.originalUrl,
    },
    "Request failed",
  );

  response.status(statusCode).json({
    status: "error",
    error: { code, message },
    requestId: request.requestId,
  });
};
