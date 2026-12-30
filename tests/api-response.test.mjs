import assert from "node:assert/strict";
import { test } from "node:test";
import { SignJWT } from "jose";
import { z } from "zod";
import { env, validateEnvironmentConfiguration } from "../dist/config/env.js";
import { createAuthenticationMiddleware } from "../dist/middleware/authenticate.js";
import { authorizeRoles } from "../dist/middleware/authorize.js";
import { errorHandler } from "../dist/middleware/error-handler.js";
import { notFoundHandler } from "../dist/middleware/not-found.js";
import { requestIdMiddleware } from "../dist/middleware/request-id.js";
import { validate } from "../dist/middleware/validate.js";
import {
  createGoogleLinkController,
  createGoogleLoginController,
  createLoginController,
  createLogoutController,
  createRefreshController,
  createRegisterCustomerController,
} from "../dist/modules/auth/auth.controller.js";
import { createAuthService } from "../dist/modules/auth/auth.service.js";
import { refreshCookieName, refreshCookieOptions } from "../dist/modules/auth/cookie.js";
import { googleLinkSchema, googleLoginSchema } from "../dist/modules/auth/google.schema.js";
import { createGoogleTokenVerifier } from "../dist/modules/auth/google-token.js";
import { generateToken, hashRefreshToken, verifyToken } from "../dist/modules/auth/jwt.js";
import { loginSchema } from "../dist/modules/auth/login.schema.js";
import { hashPassword, verifyPassword } from "../dist/modules/auth/password.js";
import { registerCustomerSchema } from "../dist/modules/auth/registration.schema.js";
import { AppError } from "../dist/shared/errors/app-error.js";
import { sendCreated, sendPaginated, sendSuccess } from "../dist/shared/utils/api-response.js";

process.env.JWT_ACCESS_SECRET = "test-access-secret-with-at-least-32-characters";
process.env.JWT_REFRESH_SECRET = "test-refresh-secret-with-at-least-32-characters";

function createResponse() {
  return {
    statusCode: 200,
    body: undefined,
    headersSent: false,
    cookies: [],
    clearedCookies: [],
    status(statusCode) {
      this.statusCode = statusCode;
      return this;
    },
    json(body) {
      this.body = body;
      return this;
    },
    cookie(name, value, options) {
      this.cookies.push({ name, value, options });
      return this;
    },
    clearCookie(name, options) {
      this.clearedCookies.push({ name, options });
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

async function runRoleAuthorization({ authorization, user, allowedRoles, body = {} }) {
  const request = {
    ...createRequest(),
    body,
    get: (header) => (header === "authorization" ? authorization : undefined),
  };
  const response = createResponse();
  let middlewareError;
  const authenticate = createAuthenticationMiddleware(() => ({
    user: {
      async findUnique() {
        return user;
      },
    },
  }));
  await authenticate(request, response, (error) => {
    middlewareError = error;
  });
  if (!middlewareError) {
    authorizeRoles(...allowedRoles)(request, response, (error) => {
      middlewareError = error;
    });
  }
  return { request, response, error: middlewareError };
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

function createAuthServiceHarness({
  existingUser = null,
  userCreateError,
  profileCreateError,
  passwordMatches = true,
} = {}) {
  const state = {
    events: [],
    createdUserData: undefined,
    createdProfileData: undefined,
    transactionCount: 0,
    lookupWhere: undefined,
    verifyArguments: undefined,
  };

  const transaction = {
    user: {
      async create({ data }) {
        state.events.push("user.create");
        if (userCreateError) {
          throw userCreateError;
        }
        state.createdUserData = data;
        return {
          id: "customer-user-id",
          email: data.email,
          firstName: data.firstName,
          lastName: data.lastName,
        };
      },
    },
    customerProfile: {
      async create({ data }) {
        state.events.push("customerProfile.create");
        if (profileCreateError) {
          throw profileCreateError;
        }
        state.createdProfileData = data;
        return { id: "customer-profile-id" };
      },
    },
    refreshToken: {
      async create({ data }) {
        state.events.push("refreshToken.create");
        state.createdRefreshTokenData = data;
        return { id: "refresh-token-id" };
      },
    },
  };

  const prisma = {
    user: {
      async findFirst({ where }) {
        state.events.push("user.findFirst");
        state.lookupWhere = where;
        if (existingUser?.email.toLowerCase() === where.email.equals.toLowerCase()) {
          return existingUser;
        }
        return null;
      },
    },
    refreshToken: {
      async create({ data }) {
        state.events.push("refreshToken.create");
        state.createdRefreshTokenData = data;
        return { id: "refresh-token-id" };
      },
    },
    async $transaction(operation) {
      state.transactionCount += 1;
      state.events.push("transaction.begin");
      try {
        const result = await operation(transaction);
        state.events.push("transaction.commit");
        return result;
      } catch (error) {
        state.events.push("transaction.rollback");
        throw error;
      }
    },
  };

  const service = createAuthService({
    getPrismaClient: () => prisma,
    async hashPassword(password) {
      state.events.push("password.hash");
      state.hashedInput = password;
      return "$argon2id$test-hash";
    },
    async verifyPassword(passwordHash, password) {
      state.events.push("password.verify");
      state.verifyArguments = { passwordHash, password };
      return passwordMatches;
    },
  });

  return { service, state };
}

function createGoogleAuthHarness({
  existingUser = null,
  linkedUser = null,
  passwordMatches = true,
  identity = {
    subject: "google-subject-123",
    email: "john@example.com",
    givenName: "John",
    familyName: "Doe",
  },
} = {}) {
  const state = {
    lookupWhere: undefined,
    updatedUser: undefined,
    createdUserData: undefined,
    createdProfileData: undefined,
    storedRefreshToken: undefined,
    transactionCount: 0,
    updateManyWhere: undefined,
    updateManyData: undefined,
    updateManyCount: 1,
    passwordVerification: undefined,
  };
  const transaction = {
    user: {
      async create({ data }) {
        state.createdUserData = data;
        return {
          id: "google-user-id",
          email: data.email,
          firstName: data.firstName,
          lastName: data.lastName,
          role: data.role,
        };
      },
      async updateMany({ where, data }) {
        state.updateManyWhere = where;
        state.updateManyData = data;
        return { count: state.updateManyCount };
      },
    },
    customerProfile: {
      async create({ data }) {
        state.createdProfileData = data;
        return { id: "google-customer-profile-id" };
      },
    },
  };
  const prisma = {
    user: {
      async findFirst({ where }) {
        state.lookupWhere = where;
        return existingUser;
      },
      async findUnique({ where }) {
        if (typeof where.id === "string") {
          return existingUser?.id === where.id
            ? existingUser
            : linkedUser?.id === where.id
              ? linkedUser
              : null;
        }
        if (typeof where.googleSubject === "string") {
          return linkedUser?.googleSubject === where.googleSubject ? linkedUser : null;
        }
        return null;
      },
    },
    refreshToken: {
      async create({ data }) {
        state.storedRefreshToken = data;
        return { id: "google-refresh-id" };
      },
    },
    async $transaction(operation) {
      state.transactionCount += 1;
      return operation(transaction);
    },
  };
  const service = createAuthService({
    getPrismaClient: () => prisma,
    hashPassword: async () => "$argon2id$generated-google-password-hash",
    verifyPassword: async (passwordHash, password) => {
      state.passwordVerification = { passwordHash, password };
      return passwordMatches;
    },
    verifyGoogleToken: async () => identity,
  });
  return { service, state };
}

function parseLogin(input) {
  const result = loginSchema.safeParse(input);
  if (!result.success) {
    throw result.error;
  }
  return result.data;
}

async function runLoginController(input, service) {
  const validation = validate({ body: loginSchema });
  const request = { ...createRequest(), body: input };
  let validationError;
  validation(request, createResponse(), (error) => {
    validationError = error;
  });

  if (validationError) {
    return { validationError };
  }

  const controller = createLoginController(validation, service);
  const response = createResponse();
  let controllerError;
  try {
    await controller(request, response, () => {});
  } catch (error) {
    controllerError = error;
  }
  return { response, controllerError };
}

async function runGoogleLoginController(input, service) {
  const validation = validate({ body: googleLoginSchema });
  const request = { ...createRequest(), body: input };
  let validationError;
  validation(request, createResponse(), (error) => {
    validationError = error;
  });
  if (validationError) return { validationError };

  const controller = createGoogleLoginController(validation, service);
  const response = createResponse();
  let controllerError;
  try {
    await controller(request, response, () => {});
  } catch (error) {
    controllerError = error;
  }
  return { response, controllerError };
}

function makeGoogleTokenVerifier(payloadOrError) {
  const calls = [];
  const verifier = createGoogleTokenVerifier("google-client-id.apps.googleusercontent.com", {
    async verifyIdToken(options) {
      calls.push(options);
      if (payloadOrError instanceof Error) throw payloadOrError;
      return { getPayload: () => payloadOrError };
    },
  });
  return { verifier, calls };
}

function parseRegistration(input) {
  const result = registerCustomerSchema.safeParse(input);
  if (!result.success) {
    throw result.error;
  }
  return result.data;
}

async function runRegistrationController(input, service) {
  const validation = validate({ body: registerCustomerSchema });
  const request = { ...createRequest(), body: input };
  let validationError;
  validation(request, createResponse(), (error) => {
    validationError = error;
  });

  if (validationError) {
    return { validationError };
  }

  const controller = createRegisterCustomerController(validation, service);
  const response = createResponse();
  let controllerError;
  try {
    await controller(request, response, () => {});
  } catch (error) {
    controllerError = error;
  }
  return { response, controllerError };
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

test("registration accepts valid input and normalizes name and email", () => {
  const result = runValidation(
    { body: registerCustomerSchema },
    {
      body: {
        name: "  John   Doe  ",
        email: " JOHN@Example.COM ",
        password: "StrongPassword123!",
      },
    },
  );

  assert.equal(result.error, undefined);
  assert.deepEqual(result.getData().body, {
    firstName: "John",
    lastName: "Doe",
    email: "john@example.com",
    password: "StrongPassword123!",
  });
});

test("registration accepts a single-part name supported by the existing User fields", () => {
  const result = runValidation(
    { body: registerCustomerSchema },
    {
      body: {
        name: "Madonna",
        email: "madonna@example.com",
        password: "StrongPassword123!",
      },
    },
  );

  assert.equal(result.error, undefined);
  assert.deepEqual(result.getData().body, {
    firstName: "Madonna",
    lastName: "",
    email: "madonna@example.com",
    password: "StrongPassword123!",
  });
});

test("registration rejects an invalid email", () => {
  const result = runValidation(
    { body: registerCustomerSchema },
    { body: { name: "John Doe", email: "not-an-email", password: "StrongPassword123!" } },
  );

  assert.ok(result.error instanceof z.ZodError);
  assert.ok(result.error.issues.some((issue) => issue.path.includes("email")));
});

test("registration rejects missing required fields", () => {
  const result = runValidation({ body: registerCustomerSchema }, { body: {} });

  assert.ok(result.error instanceof z.ZodError);
  assert.deepEqual(result.error.issues.map((issue) => issue.path[0]).sort(), [
    "email",
    "name",
    "password",
  ]);
});

test("registration rejects a weak password", () => {
  const result = runValidation(
    { body: registerCustomerSchema },
    { body: { name: "John Doe", email: "john@example.com", password: "short" } },
  );

  assert.ok(result.error instanceof z.ZodError);
  assert.ok(result.error.issues.some((issue) => issue.path[0] === "password"));
});

test("registration rejects ADMIN and TECHNICIAN role submissions", () => {
  for (const role of ["ADMIN", "TECHNICIAN"]) {
    const result = runValidation(
      { body: registerCustomerSchema },
      {
        body: {
          name: "John Doe",
          email: "john@example.com",
          password: "StrongPassword123!",
          role,
        },
      },
    );

    assert.ok(result.error instanceof z.ZodError);
    assert.ok(result.error.issues.some((issue) => issue.code === "unrecognized_keys"));
  }
});

test("registration service returns conflict when normalized email already exists", async () => {
  const { service, state } = createAuthServiceHarness({
    existingUser: { id: "existing-id", email: "JOHN@EXAMPLE.COM" },
  });
  const input = parseRegistration({
    name: "John Doe",
    email: " JOHN@EXAMPLE.COM ",
    password: "StrongPassword123!",
  });

  await assert.rejects(
    service.registerCustomer(input),
    (error) => error instanceof AppError && error.statusCode === 409,
  );
  assert.equal(state.events.includes("password.hash"), false);
  assert.equal(state.transactionCount, 0);
});

test("registration maps a Prisma unique-email race to a safe conflict", async () => {
  const { service } = createAuthServiceHarness({
    userCreateError: Object.assign(new Error("database unique constraint details"), {
      code: "P2002",
      meta: { target: ["email"] },
    }),
  });

  await assert.rejects(
    service.registerCustomer(
      parseRegistration({
        name: "John Doe",
        email: "john@example.com",
        password: "StrongPassword123!",
      }),
    ),
    (error) => error instanceof AppError && error.statusCode === 409,
  );
});

test("registration hashes the password before user persistence", async () => {
  const { service, state } = createAuthServiceHarness();
  await service.registerCustomer(
    parseRegistration({
      name: "John Doe",
      email: "john@example.com",
      password: "StrongPassword123!",
    }),
  );

  assert.ok(state.events.indexOf("password.hash") < state.events.indexOf("user.create"));
  assert.equal(state.createdUserData.passwordHash, "$argon2id$test-hash");
  assert.equal("password" in state.createdUserData, false);
});

test("password hashing produces a verifiable Argon2id hash", async () => {
  const password = "StrongPassword123!";
  const hash = await hashPassword(password);

  assert.notEqual(hash, password);
  assert.match(hash, /^\$argon2id\$/);
  assert.equal(await (await import("argon2")).verify(hash, password), true);
});

test("registration transaction creates a CUSTOMER User and CustomerProfile atomically", async () => {
  const { service, state } = createAuthServiceHarness();
  const customer = await service.registerCustomer(
    parseRegistration({
      name: "John Doe",
      email: "john@example.com",
      password: "StrongPassword123!",
    }),
  );

  assert.equal(state.transactionCount, 1);
  assert.deepEqual(state.createdProfileData, { userId: "customer-user-id" });
  assert.equal(state.createdUserData.role, "CUSTOMER");
  assert.equal(state.events.at(-1), "transaction.commit");
  assert.deepEqual(customer, {
    id: "customer-user-id",
    name: "John Doe",
    email: "john@example.com",
    role: "CUSTOMER",
  });
});

test("failure creating CustomerProfile propagates so the Prisma transaction can roll back", async () => {
  const { service, state } = createAuthServiceHarness({
    profileCreateError: new Error("profile write failure"),
  });

  await assert.rejects(
    service.registerCustomer(
      parseRegistration({
        name: "John Doe",
        email: "john@example.com",
        password: "StrongPassword123!",
      }),
    ),
    /profile write failure/,
  );
  assert.equal(state.events.at(-1), "transaction.rollback");
});

test("registration controller returns the standardized safe success response", async () => {
  const { service, state } = createAuthServiceHarness();
  const { response } = await runRegistrationController(
    { name: "John Doe", email: "john@example.com", password: "StrongPassword123!" },
    service.registerCustomer,
  );

  assert.equal(response.statusCode, 201);
  assert.deepEqual(response.body, {
    success: true,
    message: "Customer registered successfully",
    data: {
      id: "customer-user-id",
      name: "John Doe",
      email: "john@example.com",
      role: "CUSTOMER",
    },
  });
  assert.equal(JSON.stringify(response.body).includes("passwordHash"), false);
  assert.equal(JSON.stringify(response.body).includes("StrongPassword123!"), false);
  assert.equal(state.createdUserData.passwordHash, "$argon2id$test-hash");
});

test("registration duplicate-email errors use the standardized HTTP 409 response", async () => {
  const duplicateError = new AppError(
    "An account with this email already exists.",
    409,
    "EMAIL_ALREADY_EXISTS",
  );
  const { controllerError, response } = await runRegistrationController(
    { name: "John Doe", email: "john@example.com", password: "StrongPassword123!" },
    async () => {
      throw duplicateError;
    },
  );

  assert.ok(controllerError instanceof AppError);
  const errorResponse = runErrorHandler(controllerError);
  assert.equal(errorResponse.statusCode, 409);
  assert.deepEqual(errorResponse.body, {
    success: false,
    message: "An account with this email already exists.",
    errors: [
      { code: "EMAIL_ALREADY_EXISTS", message: "An account with this email already exists." },
    ],
  });
  assert.equal(response.body, undefined);
});

function authenticatedUser(overrides = {}) {
  return {
    id: "login-user-id",
    email: "john@example.com",
    passwordHash: "$argon2id$stored-password-hash",
    firstName: "John",
    lastName: "Doe",
    role: "CUSTOMER",
    status: "ACTIVE",
    deletedAt: null,
    ...overrides,
  };
}

test("login service authenticates an active user and returns safe user fields", async () => {
  const { service, state } = createAuthServiceHarness({
    existingUser: authenticatedUser(),
  });

  const user = await service.login(
    parseLogin({ email: "john@example.com", password: "StrongPassword123!" }),
  );

  assert.deepEqual(user.user, {
    id: "login-user-id",
    name: "John Doe",
    email: "john@example.com",
    role: "CUSTOMER",
  });
  assert.equal(typeof user.accessToken, "string");
  assert.equal(typeof user.refreshToken, "string");
  assert.equal(state.createdRefreshTokenData.tokenHash, hashRefreshToken(user.refreshToken));
  assert.notEqual(state.createdRefreshTokenData.tokenHash, user.refreshToken);
  assert.deepEqual(state.verifyArguments, {
    passwordHash: "$argon2id$stored-password-hash",
    password: "StrongPassword123!",
  });
});

test("login validation rejects an invalid email", () => {
  const result = runValidation(
    { body: loginSchema },
    { body: { email: "not-an-email", password: "StrongPassword123!" } },
  );

  assert.ok(result.error instanceof z.ZodError);
  assert.ok(result.error.issues.some((issue) => issue.path.includes("email")));
});

test("login validation rejects a missing password", () => {
  const result = runValidation({ body: loginSchema }, { body: { email: "john@example.com" } });

  assert.ok(result.error instanceof z.ZodError);
  assert.ok(result.error.issues.some((issue) => issue.path.includes("password")));
});

test("incorrect password returns the generic authentication error", async () => {
  const { service } = createAuthServiceHarness({
    existingUser: authenticatedUser(),
    passwordMatches: false,
  });

  await assert.rejects(
    service.login(parseLogin({ email: "john@example.com", password: "WrongPassword123!" })),
    (error) =>
      error instanceof AppError &&
      error.statusCode === 401 &&
      error.message === "Invalid email or password.",
  );
});

test("unknown email returns the same generic authentication error", async () => {
  const { service, state } = createAuthServiceHarness();

  await assert.rejects(
    service.login(parseLogin({ email: "unknown@example.com", password: "StrongPassword123!" })),
    (error) =>
      error instanceof AppError &&
      error.statusCode === 401 &&
      error.message === "Invalid email or password.",
  );
  assert.equal(state.events.includes("password.verify"), false);
});

test("suspended accounts cannot log in", async () => {
  const { service, state } = createAuthServiceHarness({
    existingUser: authenticatedUser({ status: "SUSPENDED" }),
  });

  await assert.rejects(
    service.login(parseLogin({ email: "john@example.com", password: "StrongPassword123!" })),
    (error) => error instanceof AppError && error.statusCode === 401,
  );
  assert.equal(state.events.includes("password.verify"), false);
});

test("inactive accounts cannot log in", async () => {
  const { service, state } = createAuthServiceHarness({
    existingUser: authenticatedUser({ status: "INACTIVE" }),
  });

  await assert.rejects(
    service.login(parseLogin({ email: "john@example.com", password: "StrongPassword123!" })),
    (error) => error instanceof AppError && error.statusCode === 401,
  );
  assert.equal(state.events.includes("password.verify"), false);
});

test("Argon2id verification accepts the matching password and rejects a wrong password", async () => {
  const password = "StrongPassword123!";
  const passwordHash = await hashPassword(password);

  assert.equal(await verifyPassword(passwordHash, password), true);
  assert.equal(await verifyPassword(passwordHash, "WrongPassword123!"), false);
});

test("login lookup uses the same normalized, case-insensitive email", async () => {
  const { service, state } = createAuthServiceHarness({
    existingUser: authenticatedUser({ email: "JOHN@EXAMPLE.COM" }),
  });

  await service.login(parseLogin({ email: " JOHN@Example.COM ", password: "StrongPassword123!" }));

  assert.deepEqual(state.lookupWhere, {
    email: { equals: "john@example.com", mode: "insensitive" },
  });
});

test("login response excludes password, passwordHash, and internal account fields", async () => {
  const { service } = createAuthServiceHarness({
    existingUser: authenticatedUser(),
  });
  const { response } = await runLoginController(
    { email: "john@example.com", password: "StrongPassword123!" },
    service.login,
  );

  assert.deepEqual(response.body.data.user, {
    id: "login-user-id",
    name: "John Doe",
    email: "john@example.com",
    role: "CUSTOMER",
  });
  assert.equal(typeof response.body.data.accessToken, "string");
  assert.equal(response.cookies[0].name, refreshCookieName);
  assert.equal(response.cookies[0].options.httpOnly, true);
  const serialized = JSON.stringify(response.body);
  assert.equal(serialized.includes("passwordHash"), false);
  assert.equal(serialized.includes("StrongPassword123!"), false);
  assert.equal(serialized.includes("status"), false);
});

test("login uses the standardized HTTP 200 success response", async () => {
  const safeUser = {
    id: "login-user-id",
    name: "John Doe",
    email: "john@example.com",
    role: "CUSTOMER",
  };
  const { response } = await runLoginController(
    { email: "john@example.com", password: "StrongPassword123!" },
    async () => ({ user: safeUser, accessToken: "access-token", refreshToken: "refresh-token" }),
  );

  assert.equal(response.statusCode, 200);
  assert.deepEqual(response.body, {
    success: true,
    message: "Login successful",
    data: { user: safeUser, accessToken: "access-token" },
  });
});

test("login failures use the standardized generic error response", async () => {
  const { service } = createAuthServiceHarness();
  const { controllerError } = await runLoginController(
    { email: "unknown@example.com", password: "StrongPassword123!" },
    service.login,
  );

  assert.ok(controllerError instanceof AppError);
  const response = runErrorHandler(controllerError);
  assert.equal(response.statusCode, 401);
  assert.deepEqual(response.body, {
    success: false,
    message: "Invalid email or password.",
    errors: [{ code: "INVALID_CREDENTIALS", message: "Invalid email or password." }],
  });
});

test("Google ID token verifier passes the configured client ID as audience", async () => {
  const { verifier, calls } = makeGoogleTokenVerifier({
    iss: "https://accounts.google.com",
    aud: "google-client-id.apps.googleusercontent.com",
    sub: "google-sub-123",
    email: "JOHN@example.com",
    email_verified: true,
    given_name: "John",
    family_name: "Doe",
  });
  const identity = await verifier("google-id-token");
  assert.deepEqual(calls, [
    { idToken: "google-id-token", audience: "google-client-id.apps.googleusercontent.com" },
  ]);
  assert.deepEqual(identity, {
    subject: "google-sub-123",
    email: "john@example.com",
    givenName: "John",
    familyName: "Doe",
  });
});

test("Google ID token verifier rejects invalid signature, audience, and expiry errors", async () => {
  for (const message of ["Invalid token signature", "Wrong recipient", "Token used too late"]) {
    const { verifier } = makeGoogleTokenVerifier(new Error(message));
    await assert.rejects(
      verifier("invalid-google-token"),
      (error) => error instanceof AppError && error.code === "INVALID_GOOGLE_TOKEN",
    );
  }
});

test("Google ID token verifier rejects missing email and unverified email claims", async () => {
  const baseClaims = {
    iss: "https://accounts.google.com",
    aud: "google-client-id.apps.googleusercontent.com",
    sub: "google-sub-123",
  };
  for (const payload of [
    { ...baseClaims, email_verified: true },
    { ...baseClaims, email: "john@example.com", email_verified: false },
  ]) {
    const { verifier } = makeGoogleTokenVerifier(payload);
    await assert.rejects(
      verifier("google-id-token"),
      (error) => error instanceof AppError && error.code === "INVALID_GOOGLE_TOKEN",
    );
  }
});

test("Google login registers a verified customer and issues standard JWT session tokens", async () => {
  const { service, state } = createGoogleAuthHarness();
  const result = await service.googleLogin("google-id-token");

  assert.deepEqual(state.lookupWhere, {
    email: { equals: "john@example.com", mode: "insensitive" },
  });
  assert.deepEqual(state.createdUserData, {
    email: "john@example.com",
    googleSubject: "google-subject-123",
    emailVerified: true,
    passwordHash: "$argon2id$generated-google-password-hash",
    firstName: "John",
    lastName: "Doe",
    role: "CUSTOMER",
  });
  assert.deepEqual(state.createdProfileData, { userId: "google-user-id" });
  assert.equal(state.transactionCount, 1);
  assert.equal(result.user.role, "CUSTOMER");
  assert.equal(typeof result.accessToken, "string");
  assert.equal(typeof result.refreshToken, "string");
  assert.equal(state.storedRefreshToken.tokenHash, hashRefreshToken(result.refreshToken));
  assert.notEqual(state.storedRefreshToken.tokenHash, result.refreshToken);
});

test("Google login finds a linked Google identity by subject and preserves its role", async () => {
  const existingUser = {
    id: "existing-customer-id",
    email: "john@example.com",
    firstName: "John",
    lastName: "Doe",
    role: "CUSTOMER",
    status: "ACTIVE",
    deletedAt: null,
    googleSubject: "google-subject-123",
  };
  const { service, state } = createGoogleAuthHarness({ linkedUser: existingUser });
  const result = await service.googleLogin("verified-google-id-token");

  assert.deepEqual(state.lookupWhere, undefined);
  assert.equal(state.transactionCount, 0);
  assert.equal(result.user.id, existingUser.id);
  assert.equal(result.user.role, "CUSTOMER");
  assert.equal(typeof result.refreshToken, "string");
});

test("Google login returns 409 for an existing password account and issues no session", async () => {
  const existingUser = {
    id: "password-user-id",
    email: "john@example.com",
    firstName: "John",
    lastName: "Doe",
    role: "CUSTOMER",
    status: "ACTIVE",
    deletedAt: null,
    emailVerified: true,
    googleSubject: null,
  };
  const { service, state } = createGoogleAuthHarness({ existingUser });
  await assert.rejects(
    service.googleLogin("verified-google-id-token"),
    (error) => error instanceof AppError && error.code === "GOOGLE_LINK_REQUIRED",
  );
  assert.equal(state.storedRefreshToken, undefined);
  assert.equal(state.transactionCount, 0);
});

test("Google login rejects suspended and inactive linked accounts", async () => {
  for (const status of ["SUSPENDED", "INACTIVE"]) {
    const { service, state } = createGoogleAuthHarness({
      linkedUser: {
        id: "existing-user-id",
        email: "john@example.com",
        firstName: "John",
        lastName: "Doe",
        role: "CUSTOMER",
        status,
        deletedAt: null,
        googleSubject: "google-subject-123",
      },
    });
    await assert.rejects(
      service.googleLogin("verified-google-id-token"),
      (error) => error instanceof AppError && error.code === "ACCOUNT_INACTIVE",
    );
    assert.equal(state.storedRefreshToken, undefined);
  }
});

test("Google login allows linked CUSTOMER and rejects linked TECHNICIAN and ADMIN", async () => {
  const customerHarness = createGoogleAuthHarness({
    linkedUser: {
      id: "linked-customer",
      email: "john@example.com",
      firstName: "John",
      lastName: "Doe",
      role: "CUSTOMER",
      status: "ACTIVE",
      deletedAt: null,
      googleSubject: "google-subject-123",
    },
  });
  const customerResult = await customerHarness.service.googleLogin("verified-google-id-token");
  assert.equal(customerResult.user.role, "CUSTOMER");
  assert.equal(typeof customerResult.accessToken, "string");
  assert.equal(typeof customerResult.refreshToken, "string");
  assert.ok(customerHarness.state.storedRefreshToken);

  for (const role of ["TECHNICIAN", "ADMIN"]) {
    const { service, state } = createGoogleAuthHarness({
      linkedUser: {
        id: `linked-${role.toLowerCase()}`,
        email: "john@example.com",
        firstName: "John",
        lastName: "Doe",
        role,
        status: "ACTIVE",
        deletedAt: null,
        googleSubject: "google-subject-123",
      },
    });
    await assert.rejects(
      service.googleLogin("verified-google-id-token"),
      (error) =>
        error instanceof AppError &&
        error.statusCode === 403 &&
        error.code === "GOOGLE_LOGIN_CUSTOMER_ONLY",
    );
    assert.equal(state.storedRefreshToken, undefined);
  }
});

test("password-confirmed Google linking updates only the authenticated user's identity", async () => {
  const existingUser = {
    id: "password-account-id",
    email: "john@example.com",
    firstName: "John",
    lastName: "Doe",
    role: "CUSTOMER",
    status: "ACTIVE",
    deletedAt: null,
    passwordHash: "$argon2id$current-account-password-hash",
    googleSubject: null,
  };
  const { service, state } = createGoogleAuthHarness({ existingUser });
  const result = await service.linkGoogleAccount(
    existingUser.id,
    "CurrentPassword123!",
    "verified-google-id-token",
  );

  assert.deepEqual(state.passwordVerification, {
    passwordHash: existingUser.passwordHash,
    password: "CurrentPassword123!",
  });
  assert.equal(state.transactionCount, 1);
  assert.equal(state.updateManyWhere.id, existingUser.id);
  assert.equal(state.updateManyWhere.googleSubject, null);
  assert.deepEqual(state.updateManyData, {
    googleSubject: "google-subject-123",
    emailVerified: true,
  });
  assert.equal(result.user.id, existingUser.id);
  assert.equal(result.linked, true);
});

test("Google linking rejects a wrong current password", async () => {
  const { service, state } = createGoogleAuthHarness({
    existingUser: {
      id: "password-account-id",
      email: "john@example.com",
      firstName: "John",
      lastName: "Doe",
      role: "CUSTOMER",
      status: "ACTIVE",
      deletedAt: null,
      passwordHash: "$argon2id$current-account-password-hash",
      googleSubject: null,
    },
    passwordMatches: false,
  });
  await assert.rejects(
    service.linkGoogleAccount("password-account-id", "wrong-password", "verified-token"),
    (error) => error instanceof AppError && error.code === "INVALID_CREDENTIALS",
  );
  assert.equal(state.transactionCount, 0);
});

test("Google linking rejects a verified email that does not match the authenticated account", async () => {
  const { service, state } = createGoogleAuthHarness({
    existingUser: {
      id: "password-account-id",
      email: "john@example.com",
      firstName: "John",
      lastName: "Doe",
      role: "CUSTOMER",
      status: "ACTIVE",
      deletedAt: null,
      passwordHash: "$argon2id$current-account-password-hash",
      googleSubject: null,
    },
    identity: {
      subject: "google-subject-123",
      email: "different@example.com",
      givenName: "John",
      familyName: "Doe",
    },
  });
  await assert.rejects(
    service.linkGoogleAccount("password-account-id", "CurrentPassword123!", "verified-token"),
    (error) => error instanceof AppError && error.code === "GOOGLE_EMAIL_MISMATCH",
  );
  assert.equal(state.transactionCount, 0);
});

test("Google linking rejects identities already owned by another user or a different identity", async () => {
  const currentUser = {
    id: "password-account-id",
    email: "john@example.com",
    firstName: "John",
    lastName: "Doe",
    role: "CUSTOMER",
    status: "ACTIVE",
    deletedAt: null,
    passwordHash: "$argon2id$current-account-password-hash",
    googleSubject: null,
  };
  const otherOwnerHarness = createGoogleAuthHarness({
    existingUser: currentUser,
    linkedUser: {
      id: "other-account-id",
      googleSubject: "google-subject-123",
    },
  });
  await assert.rejects(
    otherOwnerHarness.service.linkGoogleAccount(
      currentUser.id,
      "CurrentPassword123!",
      "verified-token",
    ),
    (error) => error instanceof AppError && error.code === "GOOGLE_IDENTITY_CONFLICT",
  );

  const alreadyLinkedHarness = createGoogleAuthHarness({
    existingUser: { ...currentUser, googleSubject: "different-google-subject" },
  });
  await assert.rejects(
    alreadyLinkedHarness.service.linkGoogleAccount(
      currentUser.id,
      "CurrentPassword123!",
      "verified-token",
    ),
    (error) => error instanceof AppError && error.code === "GOOGLE_IDENTITY_CONFLICT",
  );
});

test("Google linking rejects inactive and suspended accounts", async () => {
  for (const status of ["INACTIVE", "SUSPENDED"]) {
    const { service, state } = createGoogleAuthHarness({
      existingUser: {
        id: "password-account-id",
        email: "john@example.com",
        firstName: "John",
        lastName: "Doe",
        role: "CUSTOMER",
        status,
        deletedAt: null,
        passwordHash: "$argon2id$current-account-password-hash",
        googleSubject: null,
      },
    });
    await assert.rejects(
      service.linkGoogleAccount("password-account-id", "CurrentPassword123!", "verified-token"),
      (error) => error instanceof AppError && error.code === "ACCOUNT_INACTIVE",
    );
    assert.equal(state.transactionCount, 0);
  }
});

test("Google login request validation rejects missing tokens and client-provided roles", () => {
  for (const body of [{}, { idToken: "token", role: "ADMIN" }]) {
    const result = runValidation({ body: googleLoginSchema }, { body });
    assert.ok(result.error instanceof z.ZodError);
  }
});

test("Google login controller returns standard safe success data and sets the refresh cookie", async () => {
  const user = {
    id: "google-user-id",
    name: "John Doe",
    email: "john@example.com",
    role: "CUSTOMER",
  };
  const { response, controllerError } = await runGoogleLoginController(
    { idToken: "verified-google-id-token" },
    async () => ({ user, accessToken: "access-token", refreshToken: "refresh-token" }),
  );

  assert.equal(controllerError, undefined);
  assert.deepEqual(response.body, {
    success: true,
    message: "Google login successful",
    data: { user, accessToken: "access-token" },
  });
  assert.equal(response.cookies[0].name, refreshCookieName);
  assert.equal(response.cookies[0].value, "refresh-token");
  assert.equal(response.cookies[0].options.httpOnly, true);
});

test("Google link controller uses the authenticated user ID and standard success envelope", async () => {
  const validation = validate({ body: googleLinkSchema });
  const request = {
    ...createRequest(),
    body: { idToken: "verified-token", currentPassword: "CurrentPassword123!" },
    authenticatedUser: { id: "authenticated-user-id" },
  };
  validation(request, createResponse(), () => {});
  let serviceArguments;
  const controller = createGoogleLinkController(validation, async (...args) => {
    serviceArguments = args;
    return {
      user: {
        id: args[0],
        name: "John Doe",
        email: "john@example.com",
        role: "CUSTOMER",
      },
      linked: true,
    };
  });
  const response = createResponse();
  await controller(request, response, () => {});

  assert.deepEqual(serviceArguments, [
    "authenticated-user-id",
    "CurrentPassword123!",
    "verified-token",
  ]);
  assert.deepEqual(response.body, {
    success: true,
    message: "Google account linked successfully",
    data: {
      user: {
        id: "authenticated-user-id",
        name: "John Doe",
        email: "john@example.com",
        role: "CUSTOMER",
      },
      linked: true,
    },
  });
});

test("Google link validation rejects client user IDs, roles, and missing password", () => {
  for (const body of [
    { idToken: "token", currentPassword: "password", userId: "other-user" },
    { idToken: "token", currentPassword: "password", role: "ADMIN" },
    { idToken: "token" },
  ]) {
    const result = runValidation({ body: googleLinkSchema }, { body });
    assert.ok(result.error instanceof z.ZodError);
  }
});

test("Google login verification errors use the standard safe error envelope", async () => {
  const { verifier } = makeGoogleTokenVerifier(new Error("Google verifier internal detail"));
  let error;
  try {
    await verifier("invalid-token");
  } catch (caught) {
    error = caught;
  }
  const response = runErrorHandler(error);
  assert.equal(response.statusCode, 401);
  assert.deepEqual(response.body, {
    success: false,
    message: "Google ID token is invalid.",
    errors: [{ code: "INVALID_GOOGLE_TOKEN", message: "Google ID token is invalid." }],
  });
  assert.equal(JSON.stringify(response.body).includes("Google verifier internal detail"), false);
});

test("JWTs include the required claims and verify for their expected type", async () => {
  const access = await generateToken("user-1", "access", 1_900_000_000);
  const verified = await verifyToken(access.token, "access", 1_900_000_001);
  assert.equal(verified.subject, "user-1");
  assert.equal(verified.tokenId, access.tokenId);
  assert.equal(verified.type, "access");
  assert.equal(verified.issuedAt, 1_900_000_000);
  assert.equal(verified.expiresAt, access.expiresAt);
  await assert.rejects(verifyToken(access.token, "refresh", 1_900_000_001));
});

test("JWT verification rejects invalid signatures and expired access tokens", async () => {
  const access = await generateToken("user-1", "access", 1_900_000_000);
  const [header, payload, signature] = access.token.split(".");
  assert.ok(header && payload && signature);
  const modifiedSignature = `${signature.startsWith("a") ? "b" : "a"}${signature.slice(1)}`;
  const modified = `${header}.${payload}.${modifiedSignature}`;
  await assert.rejects(verifyToken(modified, "access", 1_900_000_001));
  await assert.rejects(verifyToken(access.token, "access", access.expiresAt + 1));
});

function validProductionEnvironment(overrides = {}) {
  return {
    NODE_ENV: "production",
    UPSTASH_REDIS_REST_URL: "https://test-redis.upstash.io",
    UPSTASH_REDIS_REST_TOKEN: "synthetic-test-redis-token",
    RATE_LIMIT_HMAC_SECRET: Buffer.alloc(32, 9).toString("base64url"),
    ...overrides,
  };
}

test("production environment validation requires both JWT secrets", () => {
  assert.throws(
    () => validateEnvironmentConfiguration(validProductionEnvironment()),
    (error) =>
      error.message.includes("JWT_ACCESS_SECRET") && error.message.includes("JWT_REFRESH_SECRET"),
  );
  assert.throws(
    () =>
      validateEnvironmentConfiguration(
        validProductionEnvironment({
          JWT_ACCESS_SECRET: "synthetic-access-secret-with-32-or-more-characters",
        }),
      ),
    (error) => error.message.includes("JWT_REFRESH_SECRET"),
  );
  assert.throws(
    () =>
      validateEnvironmentConfiguration(
        validProductionEnvironment({
          JWT_REFRESH_SECRET: "synthetic-refresh-secret-with-32-or-more-characters",
        }),
      ),
    (error) => error.message.includes("JWT_ACCESS_SECRET"),
  );
});

test("environment validation rejects identical JWT secrets without exposing their values", () => {
  const sameSecret = "same-test-secret-with-more-than-32-characters";
  assert.throws(
    () =>
      validateEnvironmentConfiguration(
        validProductionEnvironment({
          JWT_ACCESS_SECRET: sameSecret,
          JWT_REFRESH_SECRET: sameSecret,
        }),
      ),
    (error) => {
      assert.match(error.message, /JWT_ACCESS_SECRET and JWT_REFRESH_SECRET must be different/);
      assert.equal(error.message.includes(sameSecret), false);
      return true;
    },
  );
});

test("production environment validation accepts distinct JWT secrets of at least 32 characters", () => {
  assert.doesNotThrow(() =>
    validateEnvironmentConfiguration(
      validProductionEnvironment({
        JWT_ACCESS_SECRET: "synthetic-access-secret-with-32-or-more-characters",
        JWT_REFRESH_SECRET: "synthetic-refresh-secret-with-32-or-more-characters",
      }),
    ),
  );
});

test("production environment validation rejects a short JWT secret", () => {
  assert.throws(
    () =>
      validateEnvironmentConfiguration(
        validProductionEnvironment({
          JWT_ACCESS_SECRET: "synthetic-short",
          JWT_REFRESH_SECRET: "synthetic-refresh-secret-with-32-or-more-characters",
        }),
      ),
    (error) => error.message.includes("JWT_ACCESS_SECRET") && error.message.includes("32"),
  );
});

test("Vercel Production and Preview require JWT secrets regardless of NODE_ENV", () => {
  for (const deployment of [
    { NODE_ENV: "development", VERCEL: "1", VERCEL_ENV: "production" },
    { NODE_ENV: "test", VERCEL: "1", VERCEL_ENV: "preview" },
  ]) {
    assert.throws(
      () => validateEnvironmentConfiguration(validProductionEnvironment(deployment)),
      (error) =>
        error.message.includes("JWT_ACCESS_SECRET") && error.message.includes("JWT_REFRESH_SECRET"),
      deployment.VERCEL_ENV,
    );
    assert.doesNotThrow(() =>
      validateEnvironmentConfiguration(
        validProductionEnvironment({
          ...deployment,
          JWT_ACCESS_SECRET: "synthetic-access-secret-with-32-or-more-characters",
          JWT_REFRESH_SECRET: "synthetic-refresh-secret-with-32-or-more-characters",
        }),
      ),
    );
  }
});

test("development environment validation remains compatible without JWT secrets", () => {
  const configuration = validateEnvironmentConfiguration({ NODE_ENV: "development" });
  assert.equal(configuration.JWT_ACCESS_SECRET, undefined);
  assert.equal(configuration.JWT_REFRESH_SECRET, undefined);
});

test("JWT verification rejects invalid issuer and audience", async () => {
  const issueToken = async (issuer, audience) =>
    new SignJWT({ tokenType: "access" })
      .setProtectedHeader({ alg: "HS256", typ: "JWT" })
      .setSubject("user-1")
      .setJti("test-token-id")
      .setIssuedAt()
      .setExpirationTime("15m")
      .setIssuer(issuer)
      .setAudience(audience)
      .sign(new TextEncoder().encode(process.env.JWT_ACCESS_SECRET));

  await assert.rejects(
    issueToken(`${env.JWT_ISSUER}-wrong`, env.JWT_AUDIENCE).then((token) =>
      verifyToken(token, "access"),
    ),
  );
  await assert.rejects(
    issueToken(env.JWT_ISSUER, `${env.JWT_AUDIENCE}-wrong`).then((token) =>
      verifyToken(token, "access"),
    ),
  );
});

test("SameSite=None requires production Secure cookie configuration", () => {
  assert.throws(
    () =>
      validateEnvironmentConfiguration({
        NODE_ENV: "development",
        REFRESH_COOKIE_SAME_SITE: "none",
      }),
    /REFRESH_COOKIE_SAME_SITE=none requires production Secure cookies/,
  );
  assert.equal(
    validateEnvironmentConfiguration({
      NODE_ENV: "production",
      REFRESH_COOKIE_SAME_SITE: "none",
      UPSTASH_REDIS_REST_URL: "https://test-redis.upstash.io",
      UPSTASH_REDIS_REST_TOKEN: "test-token",
      RATE_LIMIT_HMAC_SECRET: Buffer.alloc(32, 8).toString("base64url"),
      JWT_ACCESS_SECRET: "synthetic-access-secret-with-32-or-more-characters",
      JWT_REFRESH_SECRET: "synthetic-refresh-secret-with-32-or-more-characters",
    }).REFRESH_COOKIE_SAME_SITE,
    "none",
  );
});

test("refresh cookies are Secure for Production and Preview while local behavior is preserved", () => {
  const scenarios = [
    { nodeEnv: "production", vercelEnv: "production", secure: true },
    { nodeEnv: "development", vercelEnv: "production", secure: true },
    { nodeEnv: "test", vercelEnv: "preview", secure: true },
    { nodeEnv: "development", vercelEnv: "preview", secure: true },
    { nodeEnv: "development", vercelEnv: "development", secure: false },
    { nodeEnv: "test", vercelEnv: undefined, secure: false },
  ];

  for (const scenario of scenarios) {
    const options = refreshCookieOptions({
      NODE_ENV: scenario.nodeEnv,
      ...(scenario.vercelEnv ? { VERCEL_ENV: scenario.vercelEnv } : {}),
      REFRESH_COOKIE_SAME_SITE: "lax",
      JWT_REFRESH_EXPIRES_IN: "30d",
    });
    assert.equal(options.secure, scenario.secure, JSON.stringify(scenario));
    assert.equal(options.httpOnly, true);
  }

  const strictProductionOptions = refreshCookieOptions({
    NODE_ENV: "production",
    VERCEL_ENV: "production",
    REFRESH_COOKIE_SAME_SITE: "none",
    JWT_REFRESH_EXPIRES_IN: "30d",
  });
  assert.equal(strictProductionOptions.secure, true);
  assert.equal(strictProductionOptions.sameSite, "none");
});

test("refresh token rotation revokes the old digest and rejects reuse", async () => {
  const first = await generateToken("user-1", "refresh");
  const state = {
    revokedAt: null,
    storedHash: hashRefreshToken(first.token),
    replacementHash: undefined,
    updateCount: 0,
  };
  const stored = {
    id: "stored-token-1",
    userId: "user-1",
    expiresAt: new Date(first.expiresAt * 1000),
    get revokedAt() {
      return state.revokedAt;
    },
  };
  const prisma = {
    user: {
      async findUnique() {
        return { id: "user-1", status: "ACTIVE", deletedAt: null };
      },
    },
    refreshToken: {
      async findUnique({ where }) {
        return where.tokenHash === state.storedHash ? stored : null;
      },
    },
    async $transaction(operation) {
      return operation({
        refreshToken: {
          async updateMany() {
            state.updateCount += 1;
            if (state.revokedAt) return { count: 0 };
            state.revokedAt = new Date();
            return { count: 1 };
          },
          async create({ data }) {
            state.replacementHash = data.tokenHash;
            return { id: "stored-token-2" };
          },
        },
      });
    },
  };
  const service = createAuthService({
    getPrismaClient: () => prisma,
    hashPassword: async () => "unused",
    verifyPassword: async () => true,
  });

  const result = await service.refresh(first.token);
  assert.equal(typeof result.accessToken, "string");
  assert.notEqual(result.refreshToken, first.token);
  assert.equal(state.storedHash, hashRefreshToken(first.token));
  assert.equal(state.replacementHash, hashRefreshToken(result.refreshToken));
  await assert.rejects(
    service.refresh(first.token),
    (error) => error instanceof AppError && error.statusCode === 401,
  );
  assert.equal(state.updateCount, 1);
});

test("concurrent refresh requests using one token allow only one rotation", async () => {
  const first = await generateToken("user-1", "refresh");
  const state = { revoked: false, replacements: 0 };
  const stored = {
    id: "concurrent-token-1",
    userId: "user-1",
    expiresAt: new Date(first.expiresAt * 1000),
    revokedAt: null,
  };
  const prisma = {
    user: {
      async findUnique() {
        return { id: "user-1", status: "ACTIVE", deletedAt: null };
      },
    },
    refreshToken: {
      async findUnique() {
        return stored;
      },
    },
    async $transaction(operation) {
      return operation({
        refreshToken: {
          async updateMany() {
            await Promise.resolve();
            if (state.revoked) return { count: 0 };
            state.revoked = true;
            return { count: 1 };
          },
          async create() {
            state.replacements += 1;
            return { id: "concurrent-token-2" };
          },
        },
      });
    },
  };
  const service = createAuthService({
    getPrismaClient: () => prisma,
    hashPassword: async () => "unused",
    verifyPassword: async () => true,
  });

  const results = await Promise.allSettled([
    service.refresh(first.token),
    service.refresh(first.token),
  ]);
  assert.equal(results.filter((result) => result.status === "fulfilled").length, 1);
  assert.equal(results.filter((result) => result.status === "rejected").length, 1);
  assert.equal(state.replacements, 1);
});

test("expired refresh tokens are rejected before database rotation", async () => {
  const expired = await generateToken("user-1", "refresh", 1_700_000_000);
  let databaseRead = false;
  const service = createAuthService({
    getPrismaClient: () => {
      databaseRead = true;
      return {};
    },
    hashPassword: async () => "unused",
    verifyPassword: async () => true,
  });
  await assert.rejects(
    service.refresh(expired.token),
    (error) => error instanceof AppError && error.statusCode === 401,
  );
  assert.equal(databaseRead, false);
});

test("authentication middleware rejects missing and malformed Bearer tokens", async () => {
  const authenticate = createAuthenticationMiddleware(() => ({}));
  for (const authorization of [undefined, "Token abc", "Bearer", "Bearer a b"]) {
    let nextError;
    await authenticate({ get: () => authorization }, createResponse(), (error) => {
      nextError = error;
    });
    assert.ok(nextError instanceof AppError);
    assert.equal(nextError.statusCode, 401);
  }
});

test("authentication middleware rejects suspended and inactive users", async () => {
  const access = await generateToken("user-1", "access");
  for (const status of ["SUSPENDED", "INACTIVE"]) {
    const authenticate = createAuthenticationMiddleware(() => ({
      user: {
        async findUnique() {
          return {
            id: "user-1",
            email: "j@example.com",
            firstName: "J",
            lastName: "D",
            role: "CUSTOMER",
            status,
            deletedAt: null,
          };
        },
      },
    }));
    let nextError;
    await authenticate({ get: () => `Bearer ${access.token}` }, createResponse(), (error) => {
      nextError = error;
    });
    assert.ok(nextError instanceof AppError);
    assert.equal(nextError.code, "ACCOUNT_INACTIVE");
  }
});

test("authentication middleware forwards database lookup failures to the error handler", async () => {
  const access = await generateToken("user-1", "access");
  const databaseError = new Error("private database connection detail");
  const authenticate = createAuthenticationMiddleware(() => ({
    user: {
      async findUnique() {
        throw databaseError;
      },
    },
  }));
  let nextError;
  await authenticate({ get: () => `Bearer ${access.token}` }, createResponse(), (error) => {
    nextError = error;
  });

  assert.equal(nextError, databaseError);
  const response = runErrorHandler(nextError);
  assert.equal(response.statusCode, 500);
  assert.deepEqual(response.body, {
    success: false,
    message: "Something went wrong",
    errors: [],
  });
  assert.equal(JSON.stringify(response.body).includes("private database connection detail"), false);
});

function roleTestUser(role, overrides = {}) {
  return {
    id: `role-user-${String(role).toLowerCase()}`,
    email: "role-user@example.com",
    firstName: "Role",
    lastName: "User",
    role,
    status: "ACTIVE",
    deletedAt: null,
    ...overrides,
  };
}

test("RBAC returns 401 for missing and invalid access tokens", async () => {
  const user = roleTestUser("ADMIN");
  for (const authorization of [undefined, "Bearer invalid-token"]) {
    const result = await runRoleAuthorization({
      authorization,
      user,
      allowedRoles: ["ADMIN"],
    });
    assert.ok(result.error instanceof AppError);
    assert.equal(result.error.statusCode, 401);
    assert.equal(runErrorHandler(result.error).body.success, false);
  }
});

test("RBAC allows and denies each of the three database-backed roles", async () => {
  const roles = ["CUSTOMER", "TECHNICIAN", "ADMIN"];
  for (const role of roles) {
    const token = await generateToken(`role-user-${role.toLowerCase()}`, "access");
    const allowed = await runRoleAuthorization({
      authorization: `Bearer ${token.token}`,
      user: roleTestUser(role),
      allowedRoles: [role],
    });
    assert.equal(allowed.error, undefined);

    const deniedRole = roles.find((candidate) => candidate !== role);
    const denied = await runRoleAuthorization({
      authorization: `Bearer ${token.token}`,
      user: roleTestUser(role),
      allowedRoles: [deniedRole],
    });
    assert.ok(denied.error instanceof AppError);
    assert.equal(denied.error.statusCode, 403);
    assert.equal(denied.error.code, "FORBIDDEN");
    assert.deepEqual(runErrorHandler(denied.error).body, {
      success: false,
      message: "You do not have permission to access this resource.",
      errors: [
        {
          code: "FORBIDDEN",
          message: "You do not have permission to access this resource.",
        },
      ],
    });
  }
});

test("RBAC supports multiple allowed roles", async () => {
  for (const role of ["CUSTOMER", "TECHNICIAN"]) {
    const token = await generateToken(`role-user-${role.toLowerCase()}`, "access");
    const result = await runRoleAuthorization({
      authorization: `Bearer ${token.token}`,
      user: roleTestUser(role),
      allowedRoles: ["CUSTOMER", "TECHNICIAN"],
    });
    assert.equal(result.error, undefined);
  }

  const adminToken = await generateToken("role-user-admin", "access");
  const adminResult = await runRoleAuthorization({
    authorization: `Bearer ${adminToken.token}`,
    user: roleTestUser("ADMIN"),
    allowedRoles: ["CUSTOMER", "TECHNICIAN"],
  });
  assert.equal(adminResult.error.statusCode, 403);
});

test("RBAC rejects invalid configured roles and invalid database roles", async () => {
  assert.throws(() => authorizeRoles("OWNER"), /one or more supported user roles/);
  assert.throws(() => authorizeRoles(), /one or more supported user roles/);

  const token = await generateToken("role-user-owner", "access");
  const result = await runRoleAuthorization({
    authorization: `Bearer ${token.token}`,
    user: roleTestUser("OWNER"),
    allowedRoles: ["ADMIN"],
  });
  assert.ok(result.error instanceof AppError);
  assert.equal(result.error.statusCode, 403);
});

test("RBAC ignores client-provided role fields and uses the role loaded from the database", async () => {
  const token = await generateToken("role-user-customer", "access");
  const result = await runRoleAuthorization({
    authorization: `Bearer ${token.token}`,
    user: roleTestUser("CUSTOMER"),
    allowedRoles: ["ADMIN"],
    body: { role: "ADMIN" },
  });
  assert.equal(result.request.authenticatedUser.role, "CUSTOMER");
  assert.equal(result.error.statusCode, 403);
});

test("RBAC never allows inactive, suspended, or deleted users through authentication", async () => {
  const token = await generateToken("role-user-admin", "access");
  const invalidUsers = [
    roleTestUser("ADMIN", { status: "INACTIVE" }),
    roleTestUser("ADMIN", { status: "SUSPENDED" }),
    roleTestUser("ADMIN", { deletedAt: new Date() }),
  ];
  for (const user of invalidUsers) {
    const result = await runRoleAuthorization({
      authorization: `Bearer ${token.token}`,
      user,
      allowedRoles: ["ADMIN"],
    });
    assert.ok(result.error instanceof AppError);
    assert.equal(result.error.statusCode, 401);
    assert.equal(result.error.code, "ACCOUNT_INACTIVE");
  }
});

test("logout clears refresh cookies with HttpOnly security options", async () => {
  const response = createResponse();
  const controller = createLogoutController(async () => {});
  await controller({ cookies: {} }, response, () => {});
  assert.equal(response.statusCode, 200);
  assert.equal(response.clearedCookies[0].name, refreshCookieName);
  assert.equal(response.clearedCookies[0].options.httpOnly, true);
  assert.equal(refreshCookieOptions().httpOnly, true);
  assert.deepEqual(response.clearedCookies[0].options, refreshCookieOptions());
});

test("successful logout revokes the presented refresh token digest in the database", async () => {
  const rawToken = "presented-refresh-token";
  let update;
  const service = createAuthService({
    getPrismaClient: () => ({
      refreshToken: {
        async updateMany(input) {
          update = input;
          return { count: 1 };
        },
      },
    }),
    hashPassword: async () => "unused",
    verifyPassword: async () => true,
  });

  await service.logout(rawToken);
  assert.equal(update.where.tokenHash, hashRefreshToken(rawToken));
  assert.equal(update.where.revokedAt, null);
  assert.ok(update.data.revokedAt instanceof Date);
});

test("refresh endpoint rotates the cookie and returns the standard success envelope", async () => {
  const response = createResponse();
  const controller = createRefreshController(async () => ({
    accessToken: "new-access-token",
    refreshToken: "new-refresh-token",
  }));
  await controller({ cookies: { [refreshCookieName]: "old-refresh-token" } }, response, () => {});
  assert.deepEqual(response.body, {
    success: true,
    message: "Token refreshed successfully",
    data: { accessToken: "new-access-token" },
  });
  assert.equal(response.cookies[0].value, "new-refresh-token");
  assert.equal(response.cookies[0].options.httpOnly, true);
});

test("refresh endpoint rejects a missing refresh cookie with the standard error envelope", async () => {
  const response = createResponse();
  const controller = createRefreshController(async () => {
    throw new Error("Service should not be called");
  });
  let controllerError;
  try {
    await controller({ cookies: {} }, response, () => {});
  } catch (error) {
    controllerError = error;
  }
  const handled = runErrorHandler(controllerError);
  assert.equal(handled.statusCode, 401);
  assert.equal(handled.body.success, false);
  assert.deepEqual(handled.body.errors[0], {
    code: "INVALID_REFRESH_TOKEN",
    message: "Refresh token cookie is missing.",
  });
});
