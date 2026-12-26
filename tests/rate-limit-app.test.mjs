import assert from "node:assert/strict";
import { createServer } from "node:http";
import { test } from "node:test";

process.env.NODE_ENV = "test";
process.env.OPENAPI_DOCS_ENABLED = "true";
process.env.RATE_LIMIT_TRUSTED_PROXY = "direct";
process.env.STRIPE_SECRET_KEY = "sk_test_rate_limit_route_test";
process.env.STRIPE_WEBHOOK_SECRET = "whsec_rate_limit_route_test";
process.env.STRIPE_SUCCESS_URL =
  "http://localhost:5173/payment/success?session_id={CHECKOUT_SESSION_ID}";
process.env.STRIPE_CANCEL_URL = "http://localhost:5173/payment/cancelled";

const { app } = await import("../dist/app.js");
const { logger } = await import("../dist/lib/logger.js");
logger.level = "silent";

test("health, readiness, and Stripe webhook remain outside the general API rate limit", async () => {
  const server = createServer(app);
  await new Promise((resolve) => server.listen(0, "127.0.0.1", resolve));
  const address = server.address();
  assert.ok(address && typeof address === "object");
  const baseUrl = `http://127.0.0.1:${address.port}`;
  try {
    for (let index = 0; index < 300; index += 1) {
      const response = await fetch(`${baseUrl}/api/v1/__rate_limit_probe__`);
      assert.equal(response.status, 404);
    }
    const blockedApiRequest = await fetch(`${baseUrl}/api/v1/__rate_limit_probe__`);
    assert.equal(blockedApiRequest.status, 429);

    assert.equal((await fetch(`${baseUrl}/health`)).status, 200);
    assert.equal((await fetch(`${baseUrl}/api/v1/health`)).status, 200);
    assert.notEqual((await fetch(`${baseUrl}/api/v1/ready`)).status, 429);
    const docs = await fetch(`${baseUrl}/api-docs/openapi.json`);
    assert.equal(docs.status, 200);

    const webhook = await fetch(`${baseUrl}/api/v1/payments/stripe/webhook`, {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: "{}",
    });
    assert.equal(webhook.status, 400);
    assert.deepEqual(await webhook.json(), {
      success: false,
      message: "Stripe signature header is required.",
      errors: [
        {
          code: "INVALID_STRIPE_SIGNATURE",
          message: "Stripe signature header is required.",
        },
      ],
    });
  } finally {
    await new Promise((resolve, reject) =>
      server.close((error) => (error ? reject(error) : resolve())),
    );
  }
});
