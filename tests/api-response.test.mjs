import assert from "node:assert/strict";
import { test } from "node:test";
import { z } from "zod";
import { errorHandler } from "../dist/middleware/error-handler.js";
import { notFoundHandler } from "../dist/middleware/not-found.js";
import { requestIdMiddleware } from "../dist/middleware/request-id.js";
import { validate } from "../dist/middleware/validate.js";
import { AppError } from "../dist/shared/errors/app-error.js";
import { sendCreated, sendPaginated, sendSuccess } from "../dist/shared/utils/api-response.js";

function createResponse() {
  return {
    statusCode: 200,
    body: undefined,
    headersSent: false,
    status(statusCode) {
      this.statusCode = statusCode;
      return this;
    },
    json(body) {
      this.body = body;
      return this;
    },
  };
}

function createRequest() {
  return { requestId: "request-123", method: "GET", originalUrl: "/test" };
}

function runErrorHandler(error) {
  const response = createResponse();
  errorHandler(error, createRequest(), response, () => {});
  return response;
}

function runValidation(schemas, requestSections) {
  const validator = validate(schemas);
  const request = {
    ...createRequest(),
    body: {},
    params: {},
    query: {},
    headers: {},
    ...requestSections,
  };
  let validationError;
  validator(request, createResponse(), (error) => {
    validationError = error;
  });

  return {
    request,
    error: validationError,
    getData: () => validator.getData(request),
  };
}

test("success helper emits only the standard success fields", () => {
  const response = createResponse();
  sendSuccess(response, "Loaded.", { id: "item-1" });

  assert.equal(response.statusCode, 200);
  assert.deepEqual(response.body, {
    success: true,
    message: "Loaded.",
    data: { id: "item-1" },
  });
});

test("created helper uses HTTP 201 and the standard success envelope", () => {
  const response = createResponse();
  sendCreated(response, "Created.", { id: "item-1" });

  assert.equal(response.statusCode, 201);
  assert.deepEqual(response.body, {
    success: true,
    message: "Created.",
    data: { id: "item-1" },
  });
});

test("paginated helper returns pagination metadata inside data", () => {
  const response = createResponse();
  sendPaginated(response, "Loaded.", [{ id: "item-1" }], {
    page: 1,
    pageSize: 10,
    totalItems: 21,
  });

  assert.equal(response.statusCode, 200);
  assert.deepEqual(response.body, {
    success: true,
    message: "Loaded.",
    data: {
      items: [{ id: "item-1" }],
      pagination: { page: 1, pageSize: 10, totalItems: 21, totalPages: 3 },
    },
  });
});

test("paginated helper rejects invalid pagination values", () => {
  assert.throws(
    () =>
      sendPaginated(createResponse(), "Loaded.", [], {
        page: 1,
        pageSize: 0,
        totalItems: 0,
      }),
    RangeError,
  );
});

test("404 handler emits only the required error envelope", () => {
  const response = createResponse();
  notFoundHandler(createRequest(), response, () => {});

  assert.equal(response.statusCode, 404);
  assert.deepEqual(response.body, {
    success: false,
    message: "The requested resource was not found.",
    errors: [],
  });
});

test("request ID middleware makes the ID available in the HTTP response header", () => {
  const request = {
    requestId: "",
    get: () => undefined,
  };
  const response = {
    headers: {},
    setHeader(name, value) {
      this.headers[name] = value;
    },
  };
  let nextCalled = false;

  requestIdMiddleware(request, response, () => {
    nextCalled = true;
  });

  assert.equal(nextCalled, true);
  assert.ok(request.requestId.length > 0);
  assert.equal(response.headers["x-request-id"], request.requestId);
});

test("Zod errors return field-level validation details", () => {
  const result = z.object({ email: z.string().email() }).safeParse({ email: "invalid" });
  assert.equal(result.success, false);
  if (result.success) {
    return;
  }

  const response = runErrorHandler(result.error);
  assert.equal(response.statusCode, 400);
  assert.equal(response.body.success, false);
  assert.equal(response.body.message, "Validation failed");
  assert.equal(response.body.errors[0].field, "email");
  assert.equal(typeof response.body.errors[0].message, "string");
});

test("AppError preserves its status and structured errors", () => {
  const response = runErrorHandler(
    new AppError("Access denied.", 403, "FORBIDDEN", [
      {
        field: "role",
        code: "INSUFFICIENT_ROLE",
        message: "This role cannot access the resource.",
      },
    ]),
  );

  assert.equal(response.statusCode, 403);
  assert.deepEqual(response.body, {
    success: false,
    message: "Access denied.",
    errors: [
      { code: "FORBIDDEN", message: "Access denied." },
      {
        field: "role",
        code: "INSUFFICIENT_ROLE",
        message: "This role cannot access the resource.",
      },
    ],
  });
});

test("unexpected errors return a generic response without internal details", () => {
  const response = runErrorHandler(new Error("internal database detail and secret"));

  assert.equal(response.statusCode, 500);
  assert.deepEqual(response.body, {
    success: false,
    message: "Something went wrong",
    errors: [],
  });
  assert.equal(JSON.stringify(response.body).includes("internal database detail"), false);
  assert.equal(JSON.stringify(response.body).includes("secret"), false);
});

test("server-side AppErrors hide internal messages and details while preserving the code", () => {
  const response = runErrorHandler(
    new AppError("Database connection string leaked here", 500, "DATABASE_FAILURE", [
      { field: "url", message: "postgres://private-secret" },
    ]),
  );

  assert.equal(response.statusCode, 500);
  assert.deepEqual(response.body, {
    success: false,
    message: "Something went wrong",
    errors: [{ code: "DATABASE_FAILURE", message: "Something went wrong" }],
  });
  assert.equal(JSON.stringify(response.body).includes("private-secret"), false);
});

test("validation middleware accepts a valid request body", () => {
  const result = runValidation(
    { body: z.object({ name: z.string() }) },
    { body: { name: "Fieldora" } },
  );

  assert.equal(result.error, undefined);
  assert.deepEqual(result.getData(), { body: { name: "Fieldora" } });
});

test("validation middleware rejects an invalid request body", () => {
  const result = runValidation(
    { body: z.object({ email: z.string().email() }) },
    { body: { email: "invalid" } },
  );

  assert.ok(result.error instanceof z.ZodError);
  assert.throws(result.getData, /Validated request data is unavailable/);
});

test("validation middleware accepts valid URL params", () => {
  const result = runValidation(
    { params: z.object({ userId: z.string().uuid() }) },
    { params: { userId: "9d313e91-a76b-4a49-93e8-c327cf7a107f" } },
  );

  assert.equal(result.error, undefined);
  assert.deepEqual(result.getData(), {
    params: { userId: "9d313e91-a76b-4a49-93e8-c327cf7a107f" },
  });
});

test("validation middleware rejects invalid URL params", () => {
  const result = runValidation(
    { params: z.object({ userId: z.string().uuid() }) },
    { params: { userId: "not-a-uuid" } },
  );

  assert.ok(result.error instanceof z.ZodError);
});

test("validation middleware accepts valid query params and transformed output", () => {
  const result = runValidation(
    { query: z.object({ page: z.string().transform(Number) }) },
    { query: { page: "3" } },
  );

  assert.equal(result.error, undefined);
  assert.deepEqual(result.getData(), { query: { page: 3 } });
});

test("validation middleware rejects invalid query params", () => {
  const result = runValidation(
    { query: z.object({ page: z.string().regex(/^\d+$/) }) },
    { query: { page: "first" } },
  );

  assert.ok(result.error instanceof z.ZodError);
});

test("validation middleware rejects invalid request headers", () => {
  const result = runValidation(
    { headers: z.object({ "x-api-key": z.string().min(1) }) },
    { headers: { "x-api-key": "" } },
  );

  assert.ok(result.error instanceof z.ZodError);
  assert.equal(result.error.issues[0].path[0], "x-api-key");
});

test("validated request headers are accessible through getData", () => {
  const result = runValidation(
    { headers: z.object({ "x-client-version": z.string().transform((value) => value.trim()) }) },
    { headers: { "x-client-version": " 1.2.3 " } },
  );

  assert.equal(result.error, undefined);
  assert.deepEqual(result.getData(), { headers: { "x-client-version": "1.2.3" } });
});

test("validation middleware preserves nested field paths", () => {
  const result = runValidation(
    { body: z.object({ profile: z.object({ email: z.string().email() }) }) },
    { body: { profile: { email: "invalid" } } },
  );

  const response = runErrorHandler(result.error);
  assert.equal(response.statusCode, 400);
  assert.equal(response.body.errors[0].field, "profile.email");
});

test("validation middleware accepts optional fields omitted by the request", () => {
  const result = runValidation(
    { body: z.object({ nickname: z.string().optional() }) },
    { body: {} },
  );

  assert.equal(result.error, undefined);
  assert.deepEqual(result.getData(), { body: {} });
});

test("validation middleware applies defaults and transformations", () => {
  const result = runValidation(
    {
      body: z.object({
        quantity: z.string().default("2").transform(Number),
        label: z.string().transform((value) => value.trim().toLowerCase()),
      }),
    },
    { body: { label: "  FILTER  " } },
  );

  assert.equal(result.error, undefined);
  assert.deepEqual(result.getData(), { body: { quantity: 2, label: "filter" } });
});

test("one validation middleware can validate multiple request sections", () => {
  const result = runValidation(
    {
      body: z.object({ displayName: z.string() }),
      params: z.object({ id: z.string().uuid() }),
      query: z.object({ include: z.string().transform((value) => value === "true") }),
    },
    {
      body: { displayName: "Sam" },
      params: { id: "9d313e91-a76b-4a49-93e8-c327cf7a107f" },
      query: { include: "true" },
    },
  );

  assert.equal(result.error, undefined);
  assert.deepEqual(result.getData(), {
    body: { displayName: "Sam" },
    params: { id: "9d313e91-a76b-4a49-93e8-c327cf7a107f" },
    query: { include: true },
  });
});

test("validation errors use the exact standardized response envelope", () => {
  const result = runValidation(
    { body: z.object({ email: z.string().email("Invalid email address") }) },
    { body: { email: "invalid" } },
  );
  const response = runErrorHandler(result.error);

  assert.equal(response.statusCode, 400);
  assert.deepEqual(response.body, {
    success: false,
    message: "Validation failed",
    errors: [
      {
        field: "email",
        code: "invalid_string",
        message: "Invalid email address",
      },
    ],
  });
});
