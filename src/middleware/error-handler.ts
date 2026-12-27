import type { ErrorRequestHandler } from "express";
import { ZodError } from "zod";
import { logger } from "../lib/logger.js";
import { AppError } from "../shared/errors/app-error.js";
import { type ApiErrorDetail, sendFailure } from "../shared/utils/api-response.js";
import { httpStatus } from "../shared/utils/http.js";

export const errorHandler: ErrorRequestHandler = (error: unknown, request, response, next) => {
  if (response.headersSent) {
    next(error);
    return;
  }

  const isValidationError = error instanceof ZodError;
  const appError = error instanceof AppError ? error : undefined;
  const validationErrors: ApiErrorDetail[] = isValidationError
    ? error.issues.map((issue) => {
        const field = issue.path.map(String).join(".");
        return {
          ...(field ? { field } : {}),
          code: issue.code,
          message: issue.message,
        };
      })
    : [];
  const statusCode = isValidationError
    ? httpStatus.badRequest
    : (appError?.statusCode ?? httpStatus.internalServerError);
  const message = isValidationError
    ? "Validation failed"
    : appError && appError.statusCode < 500
      ? appError.message
      : "Something went wrong";

  logger.error(
    {
      requestId: request.requestId,
      method: request.method,
      path: request.path,
      statusCode,
      errorType: error instanceof Error ? error.name : typeof error,
      ...(appError ? { errorCode: appError.code } : {}),
    },
    "Request failed",
  );

  const errors = isValidationError
    ? validationErrors
    : appError
      ? appError.statusCode < 500
        ? [{ code: appError.code, message: appError.message }, ...appError.errors]
        : [{ code: appError.code, message: "Something went wrong" }]
      : [];
  sendFailure(response, statusCode, message, errors);
};
