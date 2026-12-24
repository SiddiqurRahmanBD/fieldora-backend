import type { ApiErrorDetail } from "../utils/api-response.js";

export class AppError extends Error {
  constructor(
    message: string,
    public readonly statusCode: number,
    public readonly code: string,
    public readonly errors: ApiErrorDetail[] = [],
  ) {
    super(message);
    this.name = "AppError";
  }
}
