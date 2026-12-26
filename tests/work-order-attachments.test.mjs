import assert from "node:assert/strict";
import { test } from "node:test";
import { env, validateEnvironmentConfiguration } from "../dist/config/env.js";
import { cloudinaryStorage } from "../dist/lib/cloudinary.js";
import { authorizeRoles } from "../dist/middleware/authorize.js";
import { createAttachmentService } from "../dist/modules/work-execution/attachment.service.js";
import {
  isAllowedAttachmentMimeType,
  parseAttachmentUpload,
  validateImageSignature,
} from "../dist/modules/work-execution/attachment-upload.js";
import { AppError } from "../dist/shared/errors/app-error.js";

const workOrderId = "39a1ca34-08f9-492b-bad2-99faecf327dc";
const attachmentId = "e83c89df-8143-451d-aeab-83f880633470";
const technicianId = "0c8db858-f250-4b52-afb4-c4c034fa6224";
const profileId = "8e5da13a-42bd-4bea-b15a-f39a9904aa62";
const customerId = "b505ad7e-22c1-4dd5-8779-52b285fe294c";

function createHarness(overrides = {}) {
  const calls = {};
  const state = {
    assigned: true,
    appointment: true,
    customerOwns: true,
    attachmentOwner: technicianId,
    revokeDuringUpload: false,
    revokeAfterCreate: false,
    revokeOnFirstAttachmentLookup: false,
    attachmentLookupCount: 0,
    failCreate: false,
    attachments: [],
    ...overrides,
  };
  const storage = {
    async upload(buffer, publicId, folder) {
      calls.upload = { buffer, publicId, folder };
      if (state.failUpload) throw new Error("provider error must not escape");
      if (state.revokeDuringUpload) state.assigned = false;
      return { publicId: `${folder}/${publicId}`, format: "jpg" };
    },
    async remove(publicId) {
      calls.remove = publicId;
      if (state.failRemove) throw new Error("provider deletion failed");
    },
    privateDownloadUrl(publicId, format, expiresAt) {
      calls.privateDownloadUrl = { publicId, format, expiresAt };
      return `https://private.example/${publicId}?expires=${expiresAt}`;
    },
  };
  const prisma = {
    technicianProfile: {
      async findFirst() {
        return { id: profileId };
      },
    },
    customerProfile: {
      async findUnique() {
        return { id: customerId };
      },
    },
    workOrder: {
      async findFirst(args) {
        calls.workOrder = args;
        if (args.where.customerId && !state.customerOwns) return null;
        if (args.where.assignments && !state.assigned) return null;
        return { id: workOrderId, assignments: [{ id: "assignment" }] };
      },
    },
    appointment: {
      async findFirst() {
        return state.appointment ? { id: "appointment" } : null;
      },
    },
    workOrderAttachment: {
      async create(args) {
        calls.create = args;
        if (state.failCreate) throw state.dbError ?? new Error("database error");
        const item = { id: attachmentId, createdAt: new Date(), ...args.data };
        state.attachments.push(item);
        return item;
      },
      async findMany() {
        const attachments = state.attachments.map((item) => ({ ...item }));
        if (state.revokeBeforeUrl) state.assigned = false;
        return attachments;
      },
      async findFirst(args) {
        calls.findAttachment = args;
        const attachment =
          state.attachments.find(
            (item) =>
              item.id === args.where.id &&
              item.workOrderId === args.where.workOrderId &&
              (!args.where.uploadedById || item.uploadedById === args.where.uploadedById),
          ) ?? null;
        state.attachmentLookupCount += 1;
        if (state.revokeOnFirstAttachmentLookup && state.attachmentLookupCount === 1) {
          state.assigned = false;
        }
        return attachment;
      },
      async delete(args) {
        calls.delete = args;
        if (state.failDelete) throw new Error("database delete failed");
        state.attachments = state.attachments.filter((item) => item.id !== args.where.id);
      },
    },
    async $transaction(operation, options) {
      calls.transactionOptions = options;
      const attachmentsBefore = [...state.attachments];
      try {
        return await operation(prisma);
      } catch (error) {
        state.attachments = attachmentsBefore;
        throw error;
      }
    },
  };

  const originalCreate = prisma.workOrderAttachment.create;
  prisma.workOrderAttachment.create = async (args) => {
    const item = await originalCreate(args);
    if (state.revokeAfterCreate) state.assigned = false;
    return item;
  };
  const service = createAttachmentService({
    getPrismaClient: () => prisma,
    storage,
    now: () => 1_000_000,
  });
  return { calls, state, service, storage };
}

const imageBytes = {
  "image/jpeg": Buffer.from([0xff, 0xd8, 0xff, 0x00]),
  "image/png": Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]),
  "image/webp": Buffer.from("RIFFxxxxWEBP"),
};

function runSignature(file) {
  let error;
  validateImageSignature({ file }, {}, (nextError) => {
    error = nextError;
  });
  return error;
}

for (const mimeType of Object.keys(imageBytes)) {
  test(`accepts a matching ${mimeType} content signature`, () => {
    assert.equal(runSignature({ mimetype: mimeType, buffer: imageBytes[mimeType] }), undefined);
  });
}

test("rejects an invalid image signature despite an allowed MIME type", () => {
  const error = runSignature({ mimetype: "image/png", buffer: Buffer.from("not a png") });
  assert.ok(error instanceof AppError);
  assert.equal(error.code, "INVALID_FILE_SIGNATURE");
});

test("rejects unsupported MIME types before upload", () => {
  assert.equal(isAllowedAttachmentMimeType("image/gif"), false);
  assert.equal(isAllowedAttachmentMimeType("application/octet-stream"), false);
  assert.equal(isAllowedAttachmentMimeType("image/jpeg"), true);
});

test("Cloudinary environment settings must be configured together", () => {
  assert.throws(
    () => validateEnvironmentConfiguration({ CLOUDINARY_CLOUD_NAME: "cloud" }),
    /CLOUDINARY_API_KEY.*configured together/,
  );
});

test(
  "upload without Cloudinary configuration fails before any provider request",
  {
    skip: Boolean(env.CLOUDINARY_CLOUD_NAME && env.CLOUDINARY_API_KEY && env.CLOUDINARY_API_SECRET),
  },
  async () => {
    await assert.rejects(
      cloudinaryStorage.upload(Buffer.from("unused"), "id", "folder"),
      (error) => error instanceof AppError && error.code === "UPLOADS_NOT_CONFIGURED",
    );
  },
);

test("Multer rejects a file larger than 5 MB with a standard upload error", async () => {
  const express = (await import("express")).default;
  const { createServer } = await import("node:http");
  const app = express();
  app.post("/upload", parseAttachmentUpload, (_request, response) => response.status(204).end());
  app.use((error, _request, response, _next) =>
    response.status(error.statusCode ?? 500).json({
      success: false,
      errors: [{ code: error.code }],
    }),
  );
  const server = createServer(app);
  await new Promise((resolve) => server.listen(0, "127.0.0.1", resolve));
  try {
    const address = server.address();
    const form = new FormData();
    form.append(
      "file",
      new Blob([Buffer.alloc(5 * 1024 * 1024 + 1)], { type: "image/png" }),
      "big.png",
    );
    const response = await fetch(`http://127.0.0.1:${address.port}/upload`, {
      method: "POST",
      body: form,
    });
    assert.equal(response.status, 413);
    assert.equal((await response.json()).errors[0].code, "FILE_TOO_LARGE");
  } finally {
    await new Promise((resolve, reject) =>
      server.close((error) => (error ? reject(error) : resolve())),
    );
  }
});

test("technician role middleware denies unauthenticated and non-technician requests", () => {
  const middleware = authorizeRoles("TECHNICIAN");
  for (const authenticatedUser of [undefined, { id: customerId, role: "CUSTOMER" }]) {
    let error;
    middleware({ authenticatedUser }, {}, (nextError) => {
      error = nextError;
    });
    assert.ok(error instanceof AppError);
    assert.ok([401, 403].includes(error.statusCode));
  }
});

test("valid technician upload persists metadata and uses a private expiring delivery URL", async () => {
  const harness = createHarness();
  const result = await harness.service.upload(technicianId, workOrderId, {
    buffer: imageBytes["image/jpeg"],
    originalname: "../work.jpg",
    mimetype: "image/jpeg",
    size: 4,
  });
  assert.equal(harness.calls.create.data.uploadedById, technicianId);
  assert.equal(harness.calls.create.data.workOrderId, workOrderId);
  assert.equal(
    harness.calls.create.data.storageKey,
    `${harness.calls.upload.folder}/${harness.calls.upload.publicId}`,
  );
  assert.equal(result.fileName, "work.jpg");
  assert.equal(result.sizeBytes, "4");
  assert.match(result.deliveryUrl, /^https:\/\/private\.example\//);
  assert.equal(harness.calls.privateDownloadUrl.expiresAt, 1_300);
});

for (const mimeType of ["image/png", "image/webp"]) {
  test(`persists an authorized ${mimeType} attachment`, async () => {
    const harness = createHarness();
    const result = await harness.service.upload(technicianId, workOrderId, {
      buffer: imageBytes[mimeType],
      originalname: `work.${mimeType.split("/")[1]}`,
      mimetype: mimeType,
      size: imageBytes[mimeType].length,
    });
    assert.equal(result.contentType, mimeType);
    assert.equal(result.deliveryUrl.includes("private.example"), true);
  });
}

test("technician upload is rejected for another technician's WorkOrder", async () => {
  const harness = createHarness({ assigned: false });
  await assert.rejects(
    harness.service.upload(technicianId, workOrderId, {
      buffer: imageBytes["image/jpeg"],
      originalname: "x.jpg",
      mimetype: "image/jpeg",
      size: 4,
    }),
    (error) => error instanceof AppError && error.statusCode === 404,
  );
  assert.equal(harness.calls.upload, undefined);
});

test("technician upload requires an active appointment", async () => {
  const harness = createHarness({ appointment: false });
  await assert.rejects(
    harness.service.upload(technicianId, workOrderId, {
      buffer: imageBytes["image/jpeg"],
      originalname: "x.jpg",
      mimetype: "image/jpeg",
      size: 4,
    }),
    (error) => error instanceof AppError && error.statusCode === 404,
  );
  assert.equal(harness.calls.upload, undefined);
});

test("authorization revoked during Cloudinary upload prevents attachment persistence", async () => {
  const harness = createHarness({ revokeDuringUpload: true });
  await assert.rejects(
    harness.service.upload(technicianId, workOrderId, {
      buffer: imageBytes["image/jpeg"],
      originalname: "x.jpg",
      mimetype: "image/jpeg",
      size: 4,
    }),
    (error) => error instanceof AppError && error.statusCode === 404,
  );
  assert.equal(harness.calls.create, undefined);
  assert.equal(harness.state.attachments.length, 0);
  assert.ok(harness.calls.remove);
});

test("cleanup failure after revoked upload preserves the authorization error", async () => {
  const harness = createHarness({ revokeDuringUpload: true, failRemove: true });
  await assert.rejects(
    harness.service.upload(technicianId, workOrderId, {
      buffer: imageBytes["image/jpeg"],
      originalname: "x.jpg",
      mimetype: "image/jpeg",
      size: 4,
    }),
    (error) => error instanceof AppError && error.statusCode === 404,
  );
  assert.equal(harness.calls.create, undefined);
});

test("authorization revoked after attachment insert rolls the serializable transaction back", async () => {
  const harness = createHarness({ revokeAfterCreate: true });
  await assert.rejects(
    harness.service.upload(technicianId, workOrderId, {
      buffer: imageBytes["image/jpeg"],
      originalname: "x.jpg",
      mimetype: "image/jpeg",
      size: 4,
    }),
    (error) => error instanceof AppError && error.statusCode === 404,
  );
  assert.equal(harness.state.attachments.length, 0);
  assert.ok(harness.calls.remove);
  assert.equal(harness.calls.transactionOptions.isolationLevel, "Serializable");
});

test("Cloudinary upload errors become a safe provider error", async () => {
  const harness = createHarness({ failUpload: true });
  await assert.rejects(
    harness.service.upload(technicianId, workOrderId, {
      buffer: imageBytes["image/jpeg"],
      originalname: "x.jpg",
      mimetype: "image/jpeg",
      size: 4,
    }),
    (error) => error instanceof AppError && error.code === "CLOUDINARY_UPLOAD_FAILED",
  );
});

test("Prisma persistence failure attempts Cloudinary cleanup and preserves the database error", async () => {
  const dbError = new Error("original database failure");
  const harness = createHarness({ failCreate: true, dbError });
  await assert.rejects(
    harness.service.upload(technicianId, workOrderId, {
      buffer: imageBytes["image/jpeg"],
      originalname: "x.jpg",
      mimetype: "image/jpeg",
      size: 4,
    }),
    (error) => error === dbError,
  );
  assert.equal(
    harness.calls.remove,
    `${harness.calls.upload.folder}/${harness.calls.upload.publicId}`,
  );
});

test("Cloudinary cleanup failure still preserves the original persistence error", async () => {
  const dbError = new Error("original database failure");
  const harness = createHarness({ failCreate: true, failRemove: true, dbError });
  await assert.rejects(
    harness.service.upload(technicianId, workOrderId, {
      buffer: imageBytes["image/jpeg"],
      originalname: "x.jpg",
      mimetype: "image/jpeg",
      size: 4,
    }),
    (error) => error === dbError,
  );
});

test("technician listing verifies assignment and returns expiring delivery URLs", async () => {
  const harness = createHarness({
    attachments: [
      {
        id: attachmentId,
        workOrderId,
        uploadedById: technicianId,
        storageKey: "fieldora/asset",
        fileName: "x.png",
        contentType: "image/png",
        sizeBytes: 12n,
        createdAt: new Date(),
      },
    ],
  });
  const result = await harness.service.listTechnician(technicianId, workOrderId);
  assert.equal(result[0].deliveryUrl.includes("private.example"), true);
  assert.equal("storageKey" in result[0], false);
});

test("revoked authorization before signed URL generation returns no URLs", async () => {
  const harness = createHarness({
    revokeBeforeUrl: true,
    attachments: [
      {
        id: attachmentId,
        workOrderId,
        uploadedById: technicianId,
        storageKey: "fieldora/asset",
        fileName: "x.png",
        contentType: "image/png",
        sizeBytes: 12n,
        createdAt: new Date(),
      },
    ],
  });
  await assert.rejects(
    harness.service.listTechnician(technicianId, workOrderId),
    (error) => error instanceof AppError && error.statusCode === 404,
  );
  assert.equal(harness.calls.privateDownloadUrl, undefined);
});

test("technician cannot delete an attachment uploaded by another user", async () => {
  const harness = createHarness({
    attachmentOwner: "another-user",
    attachments: [
      {
        id: attachmentId,
        workOrderId,
        uploadedById: "another-user",
        storageKey: "private/asset",
      },
    ],
  });
  await assert.rejects(
    harness.service.deleteTechnician(technicianId, workOrderId, attachmentId),
    (error) => error instanceof AppError && error.statusCode === 404,
  );
  assert.equal(harness.calls.remove, undefined);
});

test("authorization revoked before technician deletion prevents Cloudinary deletion", async () => {
  const harness = createHarness({
    revokeOnFirstAttachmentLookup: true,
    attachments: [
      {
        id: attachmentId,
        workOrderId,
        uploadedById: technicianId,
        storageKey: "private/asset",
      },
    ],
  });
  await assert.rejects(
    harness.service.deleteTechnician(technicianId, workOrderId, attachmentId),
    (error) => error instanceof AppError && error.statusCode === 404,
  );
  assert.equal(harness.calls.remove, undefined);
});

test("Cloudinary deletion failure does not delete the database row", async () => {
  const harness = createHarness({
    failRemove: true,
    attachments: [
      {
        id: attachmentId,
        workOrderId,
        uploadedById: technicianId,
        storageKey: "private/asset",
      },
    ],
  });
  await assert.rejects(
    harness.service.deleteTechnician(technicianId, workOrderId, attachmentId),
    (error) => error instanceof AppError && error.code === "CLOUDINARY_DELETE_FAILED",
  );
  assert.equal(harness.calls.delete, undefined);
});

test("database deletion failure after Cloudinary success is surfaced", async () => {
  const harness = createHarness({
    failDelete: true,
    attachments: [
      {
        id: attachmentId,
        workOrderId,
        uploadedById: technicianId,
        storageKey: "private/asset",
      },
    ],
  });
  await assert.rejects(
    harness.service.deleteTechnician(technicianId, workOrderId, attachmentId),
    /database delete failed/,
  );
  assert.equal(harness.calls.remove, "private/asset");
  assert.ok(harness.calls.delete);
});

test("customer list is scoped to owned WorkOrders and never includes a delivery URL", async () => {
  const harness = createHarness({
    attachments: [
      {
        id: attachmentId,
        workOrderId,
        uploadedById: technicianId,
        storageKey: "private/asset",
        fileName: "customer.png",
        contentType: "image/png",
        sizeBytes: 22n,
        createdAt: new Date(),
      },
    ],
  });
  const result = await harness.service.listCustomer(customerId, workOrderId);
  assert.equal(result[0].deliveryUrl, undefined);
  assert.equal("storageKey" in result[0], false);
  assert.equal(harness.calls.privateDownloadUrl, undefined);
});

test("customer cannot list another customer's WorkOrder attachments", async () => {
  const harness = createHarness({ customerOwns: false });
  await assert.rejects(
    harness.service.listCustomer(customerId, workOrderId),
    (error) => error instanceof AppError && error.statusCode === 404,
  );
});

test("admin list returns safe metadata and admin delete removes the authorized attachment", async () => {
  const harness = createHarness({
    attachments: [
      {
        id: attachmentId,
        workOrderId,
        uploadedById: technicianId,
        storageKey: "private/asset",
        fileName: "admin.png",
        contentType: "image/png",
        sizeBytes: 22n,
        createdAt: new Date(),
      },
    ],
  });
  const result = await harness.service.listAdmin(workOrderId);
  assert.equal(result[0].sizeBytes, "22");
  assert.equal("storageKey" in result[0], false);
  assert.deepEqual(await harness.service.deleteAdmin(workOrderId, attachmentId), {
    id: attachmentId,
    deleted: true,
  });
  assert.equal(harness.calls.transactionOptions, undefined);
  assert.equal(harness.state.attachments.length, 0);
});
