import assert from "node:assert/strict";
import { test } from "node:test";
import { z } from "zod";
import { errorHandler } from "../dist/middleware/error-handler.js";
import { notFoundHandler } from "../dist/middleware/not-found.js";
import { requestIdMiddleware } from "../dist/middleware/request-id.js";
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
  assert.equal(response.body.message, "Request validation failed.");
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
