import { Prisma, type PrismaClient } from "@prisma/client";
import type { z } from "zod";
import { getPrismaClient } from "../../lib/prisma.js";
import { AppError } from "../../shared/errors/app-error.js";
import {
  type AuditContext,
  type AuditLogClient,
  type AuditLogWriter,
  auditService,
} from "../audit/audit.service.js";
import type {
  createCustomerAddressSchema,
  updateCustomerAddressSchema,
} from "./address.schemas.js";

type AddressPrisma = Pick<PrismaClient, "customerProfile" | "address" | "$transaction"> &
  AuditLogClient;
type CreateAddress = z.output<typeof createCustomerAddressSchema>;
type UpdateAddress = z.output<typeof updateCustomerAddressSchema>;

export interface CustomerAddressServiceDependencies {
  getPrismaClient: () => AddressPrisma;
  auditLogger?: AuditLogWriter;
}

const addressSelect = {
  id: true,
  label: true,
  line1: true,
  line2: true,
  city: true,
  region: true,
  postalCode: true,
  countryCode: true,
  latitude: true,
  longitude: true,
  isDefault: true,
  createdAt: true,
  updatedAt: true,
} satisfies Prisma.AddressSelect;

function addressNotFound(): AppError {
  return new AppError("Address was not found.", 404, "ADDRESS_NOT_FOUND");
}

function defaultAddressConflict(): AppError {
  return new AppError(
    "The default address changed concurrently. Please try again.",
    409,
    "ADDRESS_DEFAULT_CONFLICT",
  );
}

function isPrismaCode(error: unknown, code: string): boolean {
  return typeof error === "object" && error !== null && "code" in error && error.code === code;
}

async function customerProfileId(prisma: AddressPrisma, userId: string): Promise<string> {
  const profile = await prisma.customerProfile.findUnique({
    where: { userId },
    select: { id: true },
  });
  if (!profile) {
    throw new AppError("Customer profile was not found.", 404, "CUSTOMER_PROFILE_NOT_FOUND");
  }
  return profile.id;
}

async function serializable<T>(
  prisma: AddressPrisma,
  operation: (transaction: Prisma.TransactionClient) => Promise<T>,
): Promise<T> {
  for (let attempt = 0; attempt < 3; attempt += 1) {
    try {
      return await prisma.$transaction(operation, {
        isolationLevel: Prisma.TransactionIsolationLevel.Serializable,
      });
    } catch (error) {
      if (isPrismaCode(error, "P2002")) throw defaultAddressConflict();
      if (!isPrismaCode(error, "P2034")) throw error;
      if (attempt === 2) throw defaultAddressConflict();
    }
  }
  throw defaultAddressConflict();
}

export function createCustomerAddressService(dependencies: CustomerAddressServiceDependencies) {
  const auditLogger = dependencies.auditLogger ?? auditService;
  return {
    async create(userId: string, input: CreateAddress, auditContext?: AuditContext) {
      const prisma = dependencies.getPrismaClient();
      const customerId = await customerProfileId(prisma, userId);
      const created = await serializable(prisma, async (transaction) => {
        if (input.isDefault) {
          await transaction.address.updateMany({
            where: { customerId, deletedAt: null, isDefault: true },
            data: { isDefault: false },
          });
        }
        return transaction.address.create({
          data: {
            customerId,
            line1: input.line1,
            city: input.city,
            countryCode: input.countryCode,
            isDefault: input.isDefault,
            ...(input.label === undefined ? {} : { label: input.label }),
            ...(input.line2 === undefined ? {} : { line2: input.line2 }),
            ...(input.region === undefined ? {} : { region: input.region }),
            ...(input.postalCode === undefined ? {} : { postalCode: input.postalCode }),
            ...(input.latitude === undefined ? {} : { latitude: input.latitude }),
            ...(input.longitude === undefined ? {} : { longitude: input.longitude }),
          },
          select: addressSelect,
        });
      });
      await auditLogger.log(
        {
          actorId: auditContext?.actorId ?? userId,
          action: "ADDRESS_CREATED",
          entityType: "Address",
          entityId: created.id,
          metadata: {
            countryCode: created.countryCode,
            isDefault: created.isDefault,
          },
          requestId: auditContext?.requestId ?? null,
          ipAddress: auditContext?.ipAddress ?? null,
        },
        prisma,
      );
      return created;
    },

    async list(userId: string) {
      const prisma = dependencies.getPrismaClient();
      const customerId = await customerProfileId(prisma, userId);
      return prisma.address.findMany({
        where: { customerId, deletedAt: null },
        select: addressSelect,
        orderBy: [{ isDefault: "desc" }, { createdAt: "desc" }, { id: "asc" }],
      });
    },

    async get(userId: string, addressId: string) {
      const prisma = dependencies.getPrismaClient();
      const customerId = await customerProfileId(prisma, userId);
      const address = await prisma.address.findFirst({
        where: { id: addressId, customerId, deletedAt: null },
        select: addressSelect,
      });
      if (!address) throw addressNotFound();
      return address;
    },

    async update(
      userId: string,
      addressId: string,
      input: UpdateAddress,
      auditContext?: AuditContext,
    ) {
      const prisma = dependencies.getPrismaClient();
      const customerId = await customerProfileId(prisma, userId);
      const result = await serializable(prisma, async (transaction) => {
        const existing = await transaction.address.findFirst({
          where: { id: addressId, customerId, deletedAt: null },
          select: { id: true },
        });
        if (!existing) throw addressNotFound();

        if (input.isDefault) {
          await transaction.address.updateMany({
            where: { customerId, deletedAt: null, isDefault: true, id: { not: addressId } },
            data: { isDefault: false },
          });
        }

        const updated = await transaction.address.updateMany({
          where: { id: addressId, customerId, deletedAt: null },
          data: {
            ...(input.label === undefined ? {} : { label: input.label }),
            ...(input.line1 === undefined ? {} : { line1: input.line1 }),
            ...(input.line2 === undefined ? {} : { line2: input.line2 }),
            ...(input.city === undefined ? {} : { city: input.city }),
            ...(input.region === undefined ? {} : { region: input.region }),
            ...(input.postalCode === undefined ? {} : { postalCode: input.postalCode }),
            ...(input.countryCode === undefined ? {} : { countryCode: input.countryCode }),
            ...(input.latitude === undefined ? {} : { latitude: input.latitude }),
            ...(input.longitude === undefined ? {} : { longitude: input.longitude }),
            ...(input.isDefault === undefined ? {} : { isDefault: input.isDefault }),
          },
        });
        if (updated.count !== 1) throw addressNotFound();

        const address = await transaction.address.findFirst({
          where: { id: addressId, customerId, deletedAt: null },
          select: addressSelect,
        });
        if (!address) throw addressNotFound();
        return address;
      });
      await auditLogger.log(
        {
          actorId: auditContext?.actorId ?? userId,
          action: "ADDRESS_UPDATED",
          entityType: "Address",
          entityId: result.id,
          metadata: {
            countryCode: result.countryCode,
            isDefault: result.isDefault,
            updatedFields: Object.keys(input).sort(),
          },
          requestId: auditContext?.requestId ?? null,
          ipAddress: auditContext?.ipAddress ?? null,
        },
        prisma,
      );
      return result;
    },

    async delete(userId: string, addressId: string, auditContext?: AuditContext) {
      const prisma = dependencies.getPrismaClient();
      const customerId = await customerProfileId(prisma, userId);
      const deleted = await prisma.address.updateMany({
        where: { id: addressId, customerId, deletedAt: null },
        data: { deletedAt: new Date(), isDefault: false },
      });
      if (deleted.count !== 1) throw addressNotFound();
      await auditLogger.log(
        {
          actorId: auditContext?.actorId ?? userId,
          action: "ADDRESS_DELETED",
          entityType: "Address",
          entityId: addressId,
          metadata: { softDeleted: true },
          requestId: auditContext?.requestId ?? null,
          ipAddress: auditContext?.ipAddress ?? null,
        },
        prisma,
      );
      return { id: addressId };
    },
  };
}

export const customerAddressService = createCustomerAddressService({ getPrismaClient });
