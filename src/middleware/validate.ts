import type { Request, RequestHandler } from "express";
import { ZodError, type ZodIssue, type ZodType, type ZodTypeDef } from "zod";

type RequestSection = "body" | "params" | "query" | "headers";

type ValidationSchema = ZodType<unknown, ZodTypeDef, unknown>;

export type ValidationSchemas = Partial<Record<RequestSection, ValidationSchema>>;

type SchemaOutput<TSchema> = TSchema extends { _output: infer TOutput } ? TOutput : never;

export type ValidatedRequestData<TSchemas extends ValidationSchemas> = {
  [TSection in keyof TSchemas]-?: SchemaOutput<TSchemas[TSection]>;
};

export type ValidationMiddleware<TSchemas extends ValidationSchemas> = RequestHandler & {
  getData(request: Request): ValidatedRequestData<TSchemas>;
};

const requestSections: RequestSection[] = ["body", "params", "query", "headers"];

/**
 * Validates configured request sections and stores their parsed output outside the Express
 * request object. Keep the returned middleware instance and call its getData() in the handler.
 */
export function validate<TSchemas extends ValidationSchemas>(
  schemas: TSchemas,
): ValidationMiddleware<TSchemas> {
  const validatedByRequest = new WeakMap<Request, Record<string, unknown>>();

  const handler: RequestHandler = (request, _response, next) => {
    const parsedData: Record<string, unknown> = {};
    const issues: ZodIssue[] = [];

    for (const section of requestSections) {
      const schema = schemas[section];
      if (!schema) {
        continue;
      }

      const result = schema.safeParse(request[section]);
      if (!result.success) {
        issues.push(
          ...result.error.issues.map((issue) => ({
            ...issue,
            path: issue.path.length > 0 ? issue.path : [section],
          })),
        );
        continue;
      }

      parsedData[section] = result.data;
    }

    if (issues.length > 0) {
      next(new ZodError(issues));
      return;
    }

    validatedByRequest.set(request, parsedData);
    next();
  };

  return Object.assign(handler, {
    getData(request: Request): ValidatedRequestData<TSchemas> {
      const parsedData = validatedByRequest.get(request);
      if (!parsedData) {
        throw new Error("Validated request data is unavailable before validation succeeds.");
      }
      return parsedData as ValidatedRequestData<TSchemas>;
    },
  });
}
