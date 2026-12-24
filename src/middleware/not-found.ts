import type { RequestHandler } from "express";
import { httpStatus } from "../shared/utils/http.js";

export const notFoundHandler: RequestHandler = (request, response) => {
  response.status(httpStatus.notFound).json({
    status: "error",
    error: { code: "NOT_FOUND", message: "The requested resource was not found." },
    requestId: request.requestId,
  });
};
