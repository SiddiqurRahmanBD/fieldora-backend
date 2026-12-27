import assert from "node:assert/strict";
import { createServer } from "node:http";
import { test } from "node:test";
import express from "express";
import helmet from "helmet";
import defaultApp, { app } from "../dist/app.js";
import { env, isOpenApiDocsEnabled, validateEnvironmentConfiguration } from "../dist/config/env.js";
import { errorHandler } from "../dist/middleware/error-handler.js";
import { notFoundHandler } from "../dist/middleware/not-found.js";
import { createOpenApiRoutes } from "../dist/routes/openapi.routes.js";

const validProductionRateLimitConfiguration = {
  UPSTASH_REDIS_REST_URL: "https://example.upstash.io",
  UPSTASH_REDIS_REST_TOKEN: "openapi-test-redis-token",
  RATE_LIMIT_HMAC_SECRET: Buffer.alloc(32, 9).toString("base64url"),
  JWT_ACCESS_SECRET: "synthetic-access-secret-with-32-or-more-characters",
  JWT_REFRESH_SECRET: "synthetic-refresh-secret-with-32-or-more-characters",
};

function getOperations(document) {
  return Object.values(document.paths).reduce((total, pathItem) => {
    return (
      total +
      Object.keys(pathItem).filter((method) =>
        ["get", "post", "put", "patch", "delete", "options", "head"].includes(method),
      ).length
    );
  }, 0);
}

function findUnresolvedReferences(value, root, path = "$") {
  if (Array.isArray(value)) {
    return value.flatMap((item, index) =>
      findUnresolvedReferences(item, root, `${path}[${index}]`),
    );
  }
  if (!value || typeof value !== "object") return [];

  const unresolved = [];
  if (typeof value.$ref === "string" && value.$ref.startsWith("#/")) {
    let target = root;
    for (const part of value.$ref.slice(2).split("/")) {
      target = target?.[part.replaceAll("~1", "/").replaceAll("~0", "~")];
    }
    if (target === undefined) unresolved.push(`${path}: ${value.$ref}`);
  }
  for (const [key, child] of Object.entries(value)) {
    unresolved.push(...findUnresolvedReferences(child, root, `${path}.${key}`));
  }
  return unresolved;
}

function docsTestApp(enabled) {
  const testApp = express();
  testApp.use(helmet());
  testApp.use(createOpenApiRoutes(enabled));
  testApp.use(notFoundHandler);
  testApp.use(errorHandler);
  return testApp;
}

test("default Vercel entrypoint and named local app export share one Express instance", async () => {
  assert.strictEqual(defaultApp, app);

  await withServer(defaultApp, async (origin) => {
    const response = await fetch(`${origin}/health`);
    assert.equal(response.status, 200);
    assert.equal((await response.json()).success, true);
  });
});

async function withServer(serverApp, callback) {
  const server = createServer(serverApp);
  await new Promise((resolve, reject) => {
    server.once("error", reject);
    server.listen(0, "127.0.0.1", resolve);
  });
  const address = server.address();
  assert.ok(address && typeof address === "object");
  try {
    await callback(`http://127.0.0.1:${address.port}`);
  } finally {
    await new Promise((resolve, reject) =>
      server.close((error) => (error ? reject(error) : resolve())),
    );
  }
}

test("documentation exposure defaults and explicit environment values follow policy", () => {
  const development = validateEnvironmentConfiguration({ NODE_ENV: "development" });
  const testEnvironment = validateEnvironmentConfiguration({ NODE_ENV: "test" });
  const production = validateEnvironmentConfiguration({
    NODE_ENV: "production",
    ...validProductionRateLimitConfiguration,
  });
  const productionDeploymentWithDevelopmentNodeEnv = validateEnvironmentConfiguration({
    NODE_ENV: "development",
    VERCEL_ENV: "production",
    ...validProductionRateLimitConfiguration,
  });
  const previewDeploymentWithTestNodeEnv = validateEnvironmentConfiguration({
    NODE_ENV: "test",
    VERCEL_ENV: "preview",
    ...validProductionRateLimitConfiguration,
  });
  const previewDeploymentWithDevelopmentNodeEnv = validateEnvironmentConfiguration({
    NODE_ENV: "development",
    VERCEL_ENV: "preview",
    ...validProductionRateLimitConfiguration,
  });
  const vercelDevelopment = validateEnvironmentConfiguration({
    NODE_ENV: "development",
    VERCEL_ENV: "development",
  });
  const productionEnabled = validateEnvironmentConfiguration({
    NODE_ENV: "production",
    OPENAPI_DOCS_ENABLED: "true",
    ...validProductionRateLimitConfiguration,
  });
  const previewEnabled = validateEnvironmentConfiguration({
    NODE_ENV: "development",
    VERCEL_ENV: "preview",
    OPENAPI_DOCS_ENABLED: "true",
    ...validProductionRateLimitConfiguration,
  });
  const explicitlyDisabled = validateEnvironmentConfiguration({
    NODE_ENV: "development",
    OPENAPI_DOCS_ENABLED: "false",
  });

  assert.equal(isOpenApiDocsEnabled(development), true);
  assert.equal(isOpenApiDocsEnabled(testEnvironment), true);
  assert.equal(isOpenApiDocsEnabled(production), false);
  assert.equal(isOpenApiDocsEnabled(productionDeploymentWithDevelopmentNodeEnv), false);
  assert.equal(isOpenApiDocsEnabled(previewDeploymentWithTestNodeEnv), false);
  assert.equal(isOpenApiDocsEnabled(previewDeploymentWithDevelopmentNodeEnv), false);
  assert.equal(isOpenApiDocsEnabled(vercelDevelopment), true);
  assert.equal(isOpenApiDocsEnabled(productionEnabled), true);
  assert.equal(isOpenApiDocsEnabled(previewEnabled), true);
  assert.equal(isOpenApiDocsEnabled(explicitlyDisabled), false);
  assert.throws(
    () =>
      validateEnvironmentConfiguration({
        NODE_ENV: "production",
        OPENAPI_DOCS_ENABLED: "yes",
        ...validProductionRateLimitConfiguration,
      }),
    /Invalid environment configuration: OPENAPI_DOCS_ENABLED/,
  );
});

test("enabled documentation serves Swagger UI and the complete OpenAPI JSON document", async () => {
  await withServer(docsTestApp(true), async (origin) => {
    const ui = await fetch(`${origin}/api-docs`);
    assert.equal(ui.status, 200);
    assert.match(ui.headers.get("content-type"), /text\/html/);
    const html = await ui.text();
    assert.match(html, /swagger-ui-bundle\.js/);
    assert.match(html, /swagger-ui-init\.js/);

    const csp = ui.headers.get("content-security-policy");
    assert.match(csp, /script-src 'self'/);
    assert.doesNotMatch(csp, /script-src[^;]*unsafe-inline/);

    const initializer = await fetch(`${origin}/api-docs/swagger-ui-init.js`);
    assert.equal(initializer.status, 200);
    const initializerText = await initializer.text();
    assert.match(initializerText, /\/api-docs\/openapi\.json/);
    assert.match(initializerText, /"persistAuthorization": false/);
    assert.match(initializerText, /"supportedSubmitMethods": \[\]/);
    assert.match(initializerText, /"validatorUrl": null/);

    const bundle = await fetch(`${origin}/api-docs/swagger-ui-bundle.js`);
    assert.equal(bundle.status, 200);
    assert.match(bundle.headers.get("content-type"), /javascript/);
    const stylesheet = await fetch(`${origin}/api-docs/swagger-ui.css`);
    assert.equal(stylesheet.status, 200);
    assert.match(stylesheet.headers.get("content-type"), /text\/css/);

    const response = await fetch(`${origin}/api-docs/openapi.json`);
    assert.equal(response.status, 200);
    assert.match(response.headers.get("content-type"), /^application\/json/);
    const document = await response.json();
    assert.equal(document.openapi, "3.1.0");
    assert.equal(document.info.title, "Fieldora API");
    assert.equal(getOperations(document), 116);
    const technicianCreation = document.paths["/api/v1/admin/users/technicians"].post;
    assert.equal(technicianCreation.operationId, "adminCreateTechnician");
    assert.equal(
      technicianCreation.requestBody.content["application/json"].schema.$ref,
      "#/components/schemas/CreateTechnicianRequest",
    );
    assert.equal(
      technicianCreation.responses["201"].$ref,
      "#/components/responses/CreatedTechnicianSuccess",
    );
    assert.equal(technicianCreation.responses["409"].$ref, "#/components/responses/Conflict");
    const operations = Object.values(document.paths).flatMap((pathItem) =>
      Object.values(pathItem).filter(
        (operation) => operation && typeof operation === "object" && operation.operationId,
      ),
    );
    assert.equal(
      new Set(operations.map((operation) => operation.operationId)).size,
      operations.length,
    );
    const registeredTags = new Set(document.tags.map((tag) => tag.name));
    for (const operation of operations) {
      for (const tag of operation.tags ?? []) {
        assert.ok(registeredTags.has(tag), `Unregistered OpenAPI tag: ${tag}`);
      }
    }
    assert.ok(document.components.securitySchemes.BearerAccessToken);
    assert.ok(document.components.securitySchemes.RefreshCookie);
    assert.ok(document.components.securitySchemes.StripeSignatureHeader);
    assert.deepEqual(findUnresolvedReferences(document, document), []);
  });
});

test("disabled documentation returns the standard 404 for every documentation path", async () => {
  await withServer(docsTestApp(false), async (origin) => {
    for (const path of [
      "/api-docs",
      "/api-docs/openapi.json",
      "/api-docs/swagger-ui-init.js",
      "/api-docs/swagger.json",
    ]) {
      const response = await fetch(`${origin}${path}`);
      assert.equal(response.status, 404, path);
      assert.match(response.headers.get("content-type"), /application\/json/);
      const body = await response.json();
      assert.equal(body.success, false);
    }
  });
});

test("the mounted application preserves health, API routing, Helmet, and CORS behavior", async () => {
  await withServer(app, async (origin) => {
    const health = await fetch(`${origin}/health`);
    assert.equal(health.status, 200);
    assert.equal((await health.json()).success, true);

    const versionedHealth = await fetch(`${origin}/api/v1/health`);
    assert.equal(versionedHealth.status, 200);
    assert.equal((await versionedHealth.json()).success, true);

    const helmetHeaders = versionedHealth.headers;
    assert.ok(helmetHeaders.get("content-security-policy"));
    assert.equal(helmetHeaders.get("x-powered-by"), null);

    const allowedOrigin = env.CLIENT_ORIGINS[0];
    const allowedCors = await fetch(`${origin}/health`, {
      headers: { Origin: allowedOrigin },
    });
    assert.equal(allowedCors.headers.get("access-control-allow-origin"), allowedOrigin);

    const rejectedCors = await fetch(`${origin}/health`, {
      headers: { Origin: "https://openapi-test.invalid" },
    });
    assert.equal(rejectedCors.status, 403);

    const docs = await fetch(`${origin}/api-docs/openapi.json`);
    assert.equal(docs.status, env.OPENAPI_DOCS_ENABLED ? 200 : 404);
  });
});
