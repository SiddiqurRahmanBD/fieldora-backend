import assert from "node:assert/strict";
import { createServer } from "node:http";
import { test } from "node:test";
import express from "express";
import { errorHandler } from "../dist/middleware/error-handler.js";
import { createTechnicianWorkExecutionRoutes } from "../dist/modules/work-execution/technician-work-execution.routes.js";
import { AppError } from "../dist/shared/errors/app-error.js";

const workOrderId = "39a1ca34-08f9-492b-bad2-99faecf327dc";
const pngBytes = Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]);

async function withRouteServer(run) {
  const app = express();
  let uploadControllerCalls = 0;
  const authenticateForTest = (request, _response, next) => {
    const authorization = request.get("authorization");
    if (!authorization) {
      next(new AppError("Authentication is required.", 401, "AUTHENTICATION_REQUIRED"));
      return;
    }
    request.authenticatedUser = {
      id: "route-test-user",
      email: "route-test@example.test",
      firstName: "Route",
      lastName: "Test",
      role: authorization === "Bearer technician" ? "TECHNICIAN" : "CUSTOMER",
    };
    next();
  };
  const routes = createTechnicianWorkExecutionRoutes({
    authenticateMiddleware: authenticateForTest,
    attachmentUploadController(_request, response) {
      uploadControllerCalls += 1;
      response.status(204).end();
    },
  });
  app.use("/api/v1/technicians", routes);
  app.use(errorHandler);
  const server = createServer(app);
  await new Promise((resolve) => server.listen(0, "127.0.0.1", resolve));
  try {
    const address = server.address();
    await run(`http://127.0.0.1:${address.port}`, () => uploadControllerCalls);
  } finally {
    await new Promise((resolve, reject) =>
      server.close((error) => (error ? reject(error) : resolve())),
    );
  }
}

function attachmentUrl(origin) {
  return `${origin}/api/v1/technicians/me/work-orders/${workOrderId}/attachments`;
}

function imageForm({ fileBytes = pngBytes, mimeType = "image/png", extraField = false } = {}) {
  const form = new FormData();
  form.append("file", new Blob([fileBytes], { type: mimeType }), "image.png");
  if (extraField) form.append("description", "unexpected");
  return form;
}

async function postUpload(url, { authorization, form } = {}) {
  const headers = authorization ? { authorization } : {};
  return fetch(url, { method: "POST", headers, body: form });
}

test("rejects unauthenticated requests before parsing multipart content", async () => {
  await withRouteServer(async (origin, getControllerCalls) => {
    const response = await postUpload(attachmentUrl(origin), {
      form: imageForm({ mimeType: "image/gif" }),
    });
    const body = await response.json();
    assert.equal(response.status, 401);
    assert.equal(body.success, false);
    assert.equal(body.errors[0].code, "AUTHENTICATION_REQUIRED");
    assert.equal(getControllerCalls(), 0);
  });
});

test("rejects an incorrect role before parsing multipart content", async () => {
  await withRouteServer(async (origin, getControllerCalls) => {
    const response = await postUpload(attachmentUrl(origin), {
      authorization: "Bearer customer",
      form: imageForm({ mimeType: "image/gif" }),
    });
    const body = await response.json();
    assert.equal(response.status, 403);
    assert.equal(body.success, false);
    assert.equal(body.errors[0].code, "FORBIDDEN");
    assert.equal(getControllerCalls(), 0);
  });
});

test("authorized technicians reach the upload controller after multipart and signature validation", async () => {
  await withRouteServer(async (origin, getControllerCalls) => {
    const response = await postUpload(attachmentUrl(origin), {
      authorization: "Bearer technician",
      form: imageForm(),
    });
    assert.equal(response.status, 204);
    assert.equal(getControllerCalls(), 1);
  });
});

test("returns the standard API error envelope when the required file is missing", async () => {
  await withRouteServer(async (origin) => {
    const response = await postUpload(attachmentUrl(origin), {
      authorization: "Bearer technician",
      form: new FormData(),
    });
    const body = await response.json();
    assert.equal(response.status, 400);
    assert.equal(body.success, false);
    assert.equal(body.errors[0].code, "FILE_REQUIRED");
  });
});

test("rejects files over the configured size limit", async () => {
  await withRouteServer(async (origin) => {
    const response = await postUpload(attachmentUrl(origin), {
      authorization: "Bearer technician",
      form: imageForm({ fileBytes: Buffer.alloc(5 * 1024 * 1024 + 1) }),
    });
    const body = await response.json();
    assert.equal(response.status, 413);
    assert.equal(body.success, false);
    assert.equal(body.errors[0].code, "FILE_TOO_LARGE");
  });
});

test("rejects unsupported multipart MIME types", async () => {
  await withRouteServer(async (origin) => {
    const response = await postUpload(attachmentUrl(origin), {
      authorization: "Bearer technician",
      form: imageForm({ mimeType: "image/gif" }),
    });
    const body = await response.json();
    assert.equal(response.status, 400);
    assert.equal(body.success, false);
    assert.equal(body.errors[0].code, "UNSUPPORTED_FILE_TYPE");
  });
});

test("rejects extra multipart fields", async () => {
  await withRouteServer(async (origin) => {
    const response = await postUpload(attachmentUrl(origin), {
      authorization: "Bearer technician",
      form: imageForm({ extraField: true }),
    });
    const body = await response.json();
    assert.equal(response.status, 400);
    assert.equal(body.success, false);
    assert.equal(body.errors[0].code, "INVALID_UPLOAD");
  });
});
