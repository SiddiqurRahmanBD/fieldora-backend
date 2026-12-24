import assert from "node:assert/strict";
import { test } from "node:test";
import { z } from "zod";
import { errorHandler } from "../dist/middleware/error-handler.js";
import { notFoundHandler } from "../dist/middleware/not-found.js";
import { requestIdMiddleware } from "../dist/middleware/request-id.js";
import { validate } from "../dist/middleware/validate.js";
import {
  createLoginController,
  createRegisterCustomerController,
} from "../dist/modules/auth/auth.controller.js";
import { createAuthService } from "../dist/modules/auth/auth.service.js";
import { loginSchema } from "../dist/modules/auth/login.schema.js";
import { hashPassword, verifyPassword } from "../dist/modules/auth/password.js";
import { registerCustomerSchema } from "../dist/modules/auth/registration.schema.js";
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

  assert.deepEqual(user, {
    id: "login-user-id",
    name: "John Doe",
    email: "john@example.com",
    role: "CUSTOMER",
  });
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

  assert.deepEqual(response.body.data, {
    user: {
      id: "login-user-id",
      name: "John Doe",
      email: "john@example.com",
      role: "CUSTOMER",
    },
  });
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
    async () => safeUser,
  );

  assert.equal(response.statusCode, 200);
  assert.deepEqual(response.body, {
    success: true,
    message: "Login successful",
    data: { user: safeUser },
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
