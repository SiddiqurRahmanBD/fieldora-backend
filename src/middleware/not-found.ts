import type { RequestHandler } from "express";
import { sendFailure } from "../shared/utils/api-response.js";
import { httpStatus } from "../shared/utils/http.js";

export const notFoundHandler: RequestHandler = (_request, response) => {
  sendFailure(response, httpStatus.notFound, "The requested resource was not found.", []);
};
