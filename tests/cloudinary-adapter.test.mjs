import assert from "node:assert/strict";
import { Writable } from "node:stream";
import { test } from "node:test";
import { createCloudinaryStorage } from "../dist/lib/cloudinary.js";
import { AppError } from "../dist/shared/errors/app-error.js";

function createSdk(overrides = {}) {
  const calls = { config: [], upload: [], destroy: [], privateUrl: [] };
  const sdk = {
    config(configuration) {
      calls.config.push(configuration);
    },
    uploader: {
      upload_stream(options, callback) {
        calls.upload.push(options);
        return new Writable({
          write(_chunk, _encoding, done) {
            done();
          },
          final(done) {
            callback(null, { public_id: "fieldora/test-asset", format: "png" });
            done();
          },
        });
      },
      async destroy(publicId, options) {
        calls.destroy.push({ publicId, options });
        return { result: "ok" };
      },
    },
    utils: {
      private_download_url(publicId, format, options) {
        calls.privateUrl.push({ publicId, format, options });
        return "https://unit.test/private-download";
      },
    },
    ...overrides,
  };
  return { calls, sdk };
}

const completeConfiguration = {
  cloudName: "test-cloud",
  apiKey: "test-api-key",
  apiSecret: "test-api-secret",
};

test("configures the Cloudinary SDK securely before authenticated asset upload", async () => {
  const { calls, sdk } = createSdk();
  const storage = createCloudinaryStorage(sdk, () => completeConfiguration);

  const result = await storage.upload(
    Buffer.from("image bytes"),
    "asset-id",
    "fieldora/work-orders/order-id",
  );

  assert.deepEqual(calls.config, [
    {
      cloud_name: "test-cloud",
      api_key: "test-api-key",
      api_secret: "test-api-secret",
      secure: true,
    },
  ]);
  assert.deepEqual(calls.upload, [
    {
      folder: "fieldora/work-orders/order-id",
      public_id: "asset-id",
      resource_type: "image",
      type: "authenticated",
      overwrite: false,
      unique_filename: false,
    },
  ]);
  assert.deepEqual(result, { publicId: "fieldora/test-asset", format: "png" });
});

test("passes private authenticated asset deletion options and accepts an already missing asset", async () => {
  const { calls, sdk } = createSdk({
    uploader: {
      async destroy(publicId, options) {
        calls.destroy.push({ publicId, options });
        return { result: "not found" };
      },
    },
  });
  const storage = createCloudinaryStorage(sdk, () => completeConfiguration);

  await storage.remove("fieldora/work-orders/order-id/asset-id");

  assert.deepEqual(calls.destroy, [
    {
      publicId: "fieldora/work-orders/order-id/asset-id",
      options: { resource_type: "image", type: "authenticated", invalidate: true },
    },
  ]);
});

test("generates a private download URL with the supplied expiration timestamp", () => {
  const { calls, sdk } = createSdk();
  const storage = createCloudinaryStorage(sdk, () => completeConfiguration);

  const url = storage.privateDownloadUrl("fieldora/private/asset", "webp", 1_900_000_000);

  assert.equal(url, "https://unit.test/private-download");
  assert.deepEqual(calls.privateUrl, [
    {
      publicId: "fieldora/private/asset",
      format: "webp",
      options: {
        resource_type: "image",
        type: "authenticated",
        expires_at: 1_900_000_000,
      },
    },
  ]);
});

test("propagates Cloudinary upload callback failures to the service boundary", async () => {
  const providerFailure = new Error("mock upload failure");
  const { calls, sdk } = createSdk({
    uploader: {
      upload_stream(options, callback) {
        calls.upload.push(options);
        return new Writable({
          write(_chunk, _encoding, done) {
            done();
          },
          final(done) {
            callback(providerFailure, undefined);
            done();
          },
        });
      },
      async destroy() {
        return { result: "ok" };
      },
    },
  });
  const storage = createCloudinaryStorage(sdk, () => completeConfiguration);

  await assert.rejects(
    storage.upload(Buffer.from("image bytes"), "asset-id", "folder"),
    (error) => {
      assert.equal(error, providerFailure);
      return true;
    },
  );
});

test("propagates Cloudinary deletion failures and rejects unexpected deletion results", async () => {
  const providerFailure = new Error("mock delete failure");
  const { sdk } = createSdk({
    uploader: {
      async destroy() {
        throw providerFailure;
      },
    },
  });
  const storage = createCloudinaryStorage(sdk, () => completeConfiguration);
  await assert.rejects(
    storage.remove("fieldora/private/asset"),
    (error) => error === providerFailure,
  );

  const unexpectedResultStorage = createCloudinaryStorage(
    createSdk({
      uploader: {
        async destroy() {
          return { result: "denied" };
        },
      },
    }).sdk,
    () => completeConfiguration,
  );
  await assert.rejects(unexpectedResultStorage.remove("fieldora/private/asset"), /did not confirm/);
});

for (const configuration of [
  { cloudName: undefined, apiKey: undefined, apiSecret: undefined },
  { cloudName: "test-cloud", apiKey: undefined, apiSecret: "test-api-secret" },
]) {
  test("rejects missing or incomplete Cloudinary configuration before SDK calls", async () => {
    const { calls, sdk } = createSdk();
    const storage = createCloudinaryStorage(sdk, () => configuration);

    await assert.rejects(
      storage.upload(Buffer.from("unused"), "asset-id", "folder"),
      (error) =>
        error instanceof AppError &&
        error.statusCode === 503 &&
        error.code === "UPLOADS_NOT_CONFIGURED",
    );
    assert.deepEqual(calls.config, []);
    assert.deepEqual(calls.upload, []);
  });
}
