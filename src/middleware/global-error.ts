import type { ErrorRequestHandler } from "express";
import { errorHandler } from "./error-handler.js";

export const globalError: ErrorRequestHandler = errorHandler;
export { errorHandler as globalErrorHandler };
export default globalError;
