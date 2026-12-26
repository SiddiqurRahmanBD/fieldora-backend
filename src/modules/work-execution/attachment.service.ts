import { randomUUID } from "node:crypto";
import { Prisma, type PrismaClient } from "@prisma/client";
import { cloudinaryStorage, type StoredCloudinaryImage } from "../../lib/cloudinary.js";
import { logger } from "../../lib/logger.js";
import { getPrismaClient } from "../../lib/prisma.js";
import { AppError } from "../../shared/errors/app-error.js";

type AttachmentPrisma = Pick<
  PrismaClient,
  | "technicianProfile"
  | "customerProfile"
  | "workOrder"
  | "appointment"
  | "workOrderAttachment"
  | "$transaction"
>;

export interface AttachmentStorage {
  upload(buffer: Buffer, publicId: string, folder: string): Promise<StoredCloudinaryImage>;
  remove(publicId: string): Promise<void>;
  privateDownloadUrl(publicId: string, format: string, expiresAt: number): string;
}

interface Dependencies {
  getPrismaClient: () => AttachmentPrisma;
  storage: AttachmentStorage;
  now: () => number;
}

export interface AttachmentFile {
  buffer: Buffer;
  originalname: string;
  mimetype: string;
  size: number;
}

const metadataSelect = {
  id: true,
  workOrderId: true,
  uploadedById: true,
  fileName: true,
  contentType: true,
  sizeBytes: true,
  createdAt: true,
  storageKey: true,
};

const formatByMime = {
  "image/jpeg": "jpg",
  "image/png": "png",
  "image/webp": "webp",
} as const;

function notFound(): AppError {
  return new AppError(
    "Work order or attachment was not found.",
    404,
    "WORK_ORDER_ATTACHMENT_NOT_FOUND",
  );
}

function safeFileName(value: string): string {
  const normalized = value.replaceAll("\\", "/").split("/").at(-1) ?? "image";
  const safe = [...normalized]
    .map((character) => {
      const code = character.codePointAt(0) ?? 0;
      return code < 32 || code === 127 ? "_" : character;
    })
    .join("")
    .trim();
  return (safe || "image").slice(0, 255);
}

function serializedMetadata<T extends { sizeBytes: bigint }>(attachment: T) {
  const { storageKey: _storageKey, ...metadata } = attachment as T & { storageKey?: string };
  return { ...metadata, sizeBytes: attachment.sizeBytes.toString() };
}

function deliveryUrl(
  storage: AttachmentStorage,
  attachment: { storageKey: string; contentType: string },
  now: () => number,
) {
  const format = formatByMime[attachment.contentType as keyof typeof formatByMime];
  if (!format)
    throw new AppError("Attachment type is not supported.", 500, "INVALID_ATTACHMENT_TYPE");
  return storage.privateDownloadUrl(attachment.storageKey, format, Math.floor(now() / 1000) + 300);
}

export function createAttachmentService(dependencies: Dependencies) {
  const technicianScope = async (
    prisma: Prisma.TransactionClient | AttachmentPrisma,
    userId: string,
    workOrderId: string,
  ) => {
    const profile = await prisma.technicianProfile.findFirst({
      where: {
        userId,
        deletedAt: null,
        user: { is: { role: "TECHNICIAN", status: "ACTIVE", deletedAt: null } },
      },
      select: { id: true },
    });
    if (!profile) throw notFound();
    const workOrder = await prisma.workOrder.findFirst({
      where: {
        id: workOrderId,
        deletedAt: null,
        status: { in: ["SCHEDULED", "IN_PROGRESS"] },
        assignments: { some: { technicianProfileId: profile.id, status: "ACCEPTED" } },
      },
      select: {
        id: true,
        assignments: {
          where: { technicianProfileId: profile.id, status: "ACCEPTED" },
          select: { id: true },
        },
      },
    });
    const assignment = workOrder?.assignments[0];
    if (!workOrder || !assignment) throw notFound();
    const appointment = await prisma.appointment.findFirst({
      where: {
        workOrderId,
        assignmentId: assignment.id,
        technicianProfileId: profile.id,
        status: { in: ["SCHEDULED", "CONFIRMED", "IN_PROGRESS"] },
      },
      select: { id: true },
    });
    if (!appointment) throw notFound();
    return { technicianProfileId: profile.id };
  };

  const list = async (workOrderId: string) => {
    const attachments = await dependencies.getPrismaClient().workOrderAttachment.findMany({
      where: { workOrderId },
      select: metadataSelect,
      orderBy: [{ createdAt: "desc" }, { id: "asc" }],
    });
    return attachments.map((attachment) => serializedMetadata(attachment));
  };

  return {
    async upload(userId: string, workOrderId: string, file: AttachmentFile) {
      const prisma = dependencies.getPrismaClient();
      await technicianScope(prisma, userId, workOrderId);
      const publicId = randomUUID();
      let uploaded: StoredCloudinaryImage;
      try {
        uploaded = await dependencies.storage.upload(
          file.buffer,
          publicId,
          `fieldora/work-orders/${workOrderId}`,
        );
      } catch (error) {
        if (error instanceof AppError) throw error;
        throw new AppError("The image could not be uploaded.", 502, "CLOUDINARY_UPLOAD_FAILED");
      }

      try {
        return await prisma.$transaction(
          async (transaction) => {
            // Cloudinary ran outside PostgreSQL. Recheck authorization against the
            // transaction snapshot before writing any attachment metadata.
            await technicianScope(transaction, userId, workOrderId);
            const attachment = await transaction.workOrderAttachment.create({
              data: {
                workOrderId,
                uploadedById: userId,
                storageKey: uploaded.publicId,
                fileName: safeFileName(file.originalname),
                contentType: file.mimetype,
                sizeBytes: BigInt(file.size),
              },
              select: metadataSelect,
            });
            // The upload response also contains a signed URL. Recheck immediately
            // before generating it so the write and URL generation share this
            // serializable authorization window.
            await technicianScope(transaction, userId, workOrderId);
            return {
              ...serializedMetadata(attachment),
              deliveryUrl: deliveryUrl(dependencies.storage, attachment, dependencies.now),
            };
          },
          { isolationLevel: Prisma.TransactionIsolationLevel.Serializable },
        );
      } catch (error) {
        try {
          await dependencies.storage.remove(uploaded.publicId);
        } catch {
          logger.warn(
            { workOrderId, stage: "database-persistence-cleanup" },
            "Cloudinary cleanup failed after attachment persistence error",
          );
        }
        throw error;
      }
    },

    async listTechnician(userId: string, workOrderId: string) {
      await technicianScope(dependencies.getPrismaClient(), userId, workOrderId);
      const attachments = await dependencies.getPrismaClient().workOrderAttachment.findMany({
        where: { workOrderId },
        select: metadataSelect,
        orderBy: [{ createdAt: "desc" }, { id: "asc" }],
      });
      const results = [];
      for (const attachment of attachments) {
        // Recheck immediately before each URL; an earlier list-level check can
        // become stale while attachment rows are being read or processed.
        await technicianScope(dependencies.getPrismaClient(), userId, workOrderId);
        results.push({
          ...serializedMetadata(attachment),
          deliveryUrl: deliveryUrl(dependencies.storage, attachment, dependencies.now),
        });
      }
      return results;
    },

    async deleteTechnician(userId: string, workOrderId: string, attachmentId: string) {
      const prisma = dependencies.getPrismaClient();
      await technicianScope(prisma, userId, workOrderId);
      const attachment = await prisma.workOrderAttachment.findFirst({
        where: { id: attachmentId, workOrderId, uploadedById: userId },
        select: { id: true, storageKey: true },
      });
      if (!attachment) throw notFound();
      // Do a fresh serializable authorization and ownership read directly before
      // crossing the database/Cloudinary boundary.
      const authorizedAttachment = await prisma.$transaction(
        async (transaction) => {
          await technicianScope(transaction, userId, workOrderId);
          const current = await transaction.workOrderAttachment.findFirst({
            where: { id: attachmentId, workOrderId, uploadedById: userId },
            select: { id: true, storageKey: true },
          });
          if (!current) throw notFound();
          return current;
        },
        { isolationLevel: Prisma.TransactionIsolationLevel.Serializable },
      );
      try {
        await dependencies.storage.remove(authorizedAttachment.storageKey);
      } catch {
        throw new AppError(
          "The attachment could not be deleted from storage.",
          502,
          "CLOUDINARY_DELETE_FAILED",
        );
      }
      try {
        await prisma.workOrderAttachment.delete({ where: { id: authorizedAttachment.id } });
      } catch (error) {
        logger.warn(
          { workOrderId, attachmentId, stage: "database-delete-after-cloudinary-delete" },
          "Attachment database deletion failed after Cloudinary deletion",
        );
        throw error;
      }
      return { id: authorizedAttachment.id, deleted: true };
    },

    async listAdmin(workOrderId: string) {
      const prisma = dependencies.getPrismaClient();
      const workOrder = await prisma.workOrder.findFirst({
        where: { id: workOrderId, deletedAt: null },
        select: { id: true },
      });
      if (!workOrder) throw notFound();
      return list(workOrderId);
    },

    async deleteAdmin(workOrderId: string, attachmentId: string) {
      const prisma = dependencies.getPrismaClient();
      const attachment = await prisma.workOrderAttachment.findFirst({
        where: { id: attachmentId, workOrderId },
        select: { id: true, storageKey: true },
      });
      if (!attachment) throw notFound();
      try {
        await dependencies.storage.remove(attachment.storageKey);
      } catch {
        throw new AppError(
          "The attachment could not be deleted from storage.",
          502,
          "CLOUDINARY_DELETE_FAILED",
        );
      }
      try {
        await prisma.workOrderAttachment.delete({ where: { id: attachment.id } });
      } catch (error) {
        logger.warn(
          { workOrderId, attachmentId, stage: "database-delete-after-cloudinary-delete" },
          "Attachment database deletion failed after Cloudinary deletion",
        );
        throw error;
      }
      return { id: attachment.id, deleted: true };
    },

    async listCustomer(userId: string, workOrderId: string) {
      const prisma = dependencies.getPrismaClient();
      const profile = await prisma.customerProfile.findUnique({
        where: { userId },
        select: { id: true },
      });
      if (!profile) throw notFound();
      const workOrder = await prisma.workOrder.findFirst({
        where: { id: workOrderId, customerId: profile.id, deletedAt: null },
        select: { id: true },
      });
      if (!workOrder) throw notFound();
      return list(workOrderId);
    },
  };
}

export const attachmentService = createAttachmentService({
  getPrismaClient,
  storage: cloudinaryStorage,
  now: () => Date.now(),
});
