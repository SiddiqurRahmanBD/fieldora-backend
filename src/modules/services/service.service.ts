import { Prisma, type PrismaClient } from "@prisma/client";
import type { z } from "zod";
import {
  type CacheStore,
  cacheNamespaces,
  cacheTtlSeconds,
  defaultCacheStore,
  getOrSetCache,
  invalidateCacheNamespace,
} from "../../lib/cache.js";
import { getPrismaClient } from "../../lib/prisma.js";
import { AppError } from "../../shared/errors/app-error.js";
import type {
  adminCategoryListQuerySchema,
  adminServiceListQuerySchema,
  createCategorySchema,
  createServiceSchema,
  discoveryCategoryQuerySchema,
  discoveryServiceQuerySchema,
  updateCategorySchema,
  updateServiceSchema,
} from "./service.schemas.js";

type ServicePrisma = Pick<
  PrismaClient,
  "service" | "serviceCategory" | "serviceRequest" | "workOrder" | "$transaction"
>;
type NewCategory = z.output<typeof createCategorySchema>;
type CategoryUpdate = z.output<typeof updateCategorySchema>;
type NewService = z.output<typeof createServiceSchema>;
type ServiceUpdate = z.output<typeof updateServiceSchema>;
type CategoryListQuery = z.output<typeof adminCategoryListQuerySchema>;
type ServiceListQuery = z.output<typeof adminServiceListQuerySchema>;
type DiscoveryCategoryQuery = z.output<typeof discoveryCategoryQuerySchema>;
type DiscoveryServiceQuery = z.output<typeof discoveryServiceQuerySchema>;

export interface ServiceManagementDependencies {
  getPrismaClient: () => ServicePrisma;
  cache?: CacheStore;
}

const adminCategorySelect = {
  id: true,
  name: true,
  slug: true,
  description: true,
  isActive: true,
  createdAt: true,
  updatedAt: true,
} satisfies Prisma.ServiceCategorySelect;

const publicCategorySelect = {
  id: true,
  name: true,
  slug: true,
  description: true,
} satisfies Prisma.ServiceCategorySelect;

const adminServiceSelect = {
  id: true,
  categoryId: true,
  name: true,
  slug: true,
  description: true,
  basePrice: true,
  currency: true,
  estimatedDurationMinutes: true,
  isActive: true,
  createdAt: true,
  updatedAt: true,
  category: { select: publicCategorySelect },
} satisfies Prisma.ServiceSelect;

const publicServiceSelect = {
  id: true,
  name: true,
  slug: true,
  description: true,
  basePrice: true,
  currency: true,
  estimatedDurationMinutes: true,
  category: { select: publicCategorySelect },
} satisfies Prisma.ServiceSelect;

function slugify(value: string): string {
  return value
    .normalize("NFKD")
    .replace(/[\u0300-\u036f]/g, "")
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-+|-+$/g, "");
}

function generatedSlug(value: string, maxLength: number): string {
  const slug = slugify(value).slice(0, maxLength).replace(/-+$/g, "");
  if (!slug) throw new AppError("A slug cannot be generated from this name.", 400, "INVALID_SLUG");
  return slug;
}

function notFound(kind: "category" | "service"): AppError {
  return new AppError(
    `${kind === "category" ? "Category" : "Service"} was not found.`,
    404,
    kind === "category" ? "CATEGORY_NOT_FOUND" : "SERVICE_NOT_FOUND",
  );
}

function conflict(message: string, code: string): AppError {
  return new AppError(message, 409, code);
}

function isPrismaCode(error: unknown, code: string): boolean {
  return typeof error === "object" && error !== null && "code" in error && error.code === code;
}

function duplicateCategory(): AppError {
  return conflict("A category with this name or slug already exists.", "CATEGORY_ALREADY_EXISTS");
}

function duplicateService(): AppError {
  return conflict("A service with this name or slug already exists.", "SERVICE_ALREADY_EXISTS");
}

async function serializable<T>(
  prisma: ServicePrisma,
  callback: (transaction: Prisma.TransactionClient) => Promise<T>,
): Promise<T> {
  for (let attempt = 0; attempt < 3; attempt += 1) {
    try {
      return await prisma.$transaction(callback, {
        isolationLevel: Prisma.TransactionIsolationLevel.Serializable,
      });
    } catch (error) {
      if (!isPrismaCode(error, "P2034")) throw error;
      if (attempt === 2) {
        throw conflict(
          "The service catalog changed concurrently. Try again.",
          "CATALOG_WRITE_CONFLICT",
        );
      }
    }
  }
  throw conflict("The service catalog could not be updated.", "CATALOG_WRITE_CONFLICT");
}

function categoryOrderBy(
  query: CategoryListQuery | DiscoveryCategoryQuery,
): Prisma.ServiceCategoryOrderByWithRelationInput {
  return query.sortBy === "createdAt" ? { createdAt: query.sortOrder } : { name: query.sortOrder };
}

function serviceOrderBy(
  query: ServiceListQuery | DiscoveryServiceQuery,
): Prisma.ServiceOrderByWithRelationInput {
  switch (query.sortBy) {
    case "price":
      return { basePrice: query.sortOrder };
    case "createdAt":
      return { createdAt: query.sortOrder };
    default:
      return { name: query.sortOrder };
  }
}

export function createServiceManagementService(dependencies: ServiceManagementDependencies) {
  const cache = dependencies.cache ?? defaultCacheStore;
  return {
    async createCategory(input: NewCategory) {
      const prisma = dependencies.getPrismaClient();
      const slug = input.slug ?? generatedSlug(input.name, 140);
      try {
        const duplicate = await prisma.serviceCategory.findFirst({
          where: {
            OR: [{ name: { equals: input.name, mode: "insensitive" } }, { slug }],
          },
          select: { id: true },
        });
        if (duplicate) throw duplicateCategory();
        const created = await prisma.serviceCategory.create({
          data: {
            name: input.name,
            slug,
            ...(input.description === undefined ? {} : { description: input.description }),
            ...(input.isActive === undefined ? {} : { isActive: input.isActive }),
          },
          select: adminCategorySelect,
        });
        await invalidateCacheNamespace(cache, cacheNamespaces.catalog);
        return created;
      } catch (error) {
        if (isPrismaCode(error, "P2002")) throw duplicateCategory();
        throw error;
      }
    },
    async listAdminCategories(query: CategoryListQuery) {
      const where: Prisma.ServiceCategoryWhereInput = {
        deletedAt: null,
        ...(query.isActive === undefined ? {} : { isActive: query.isActive }),
        ...(query.search ? { name: { contains: query.search, mode: "insensitive" } } : {}),
      };
      const prisma = dependencies.getPrismaClient();
      const [items, totalItems] = await Promise.all([
        prisma.serviceCategory.findMany({
          where,
          select: adminCategorySelect,
          orderBy: categoryOrderBy(query),
          skip: (query.page - 1) * query.pageSize,
          take: query.pageSize,
        }),
        prisma.serviceCategory.count({ where }),
      ]);
      return { items, page: query.page, pageSize: query.pageSize, totalItems };
    },
    async getAdminCategory(categoryId: string) {
      const category = await dependencies.getPrismaClient().serviceCategory.findFirst({
        where: { id: categoryId, deletedAt: null },
        select: adminCategorySelect,
      });
      if (!category) throw notFound("category");
      return category;
    },
    async updateCategory(categoryId: string, input: CategoryUpdate) {
      const prisma = dependencies.getPrismaClient();
      const current = await prisma.serviceCategory.findFirst({
        where: { id: categoryId, deletedAt: null },
        select: { id: true, name: true, slug: true },
      });
      if (!current) throw notFound("category");
      const name = input.name ?? current.name;
      const slug = input.slug ?? (input.name ? generatedSlug(name, 140) : current.slug);
      try {
        const duplicate = await prisma.serviceCategory.findFirst({
          where: {
            id: { not: categoryId },
            OR: [{ name: { equals: name, mode: "insensitive" } }, { slug }],
          },
          select: { id: true },
        });
        if (duplicate) throw duplicateCategory();
        const updated = await prisma.serviceCategory.update({
          where: { id: categoryId },
          data: {
            ...(input.name === undefined ? {} : { name }),
            ...(input.slug === undefined && input.name === undefined ? {} : { slug }),
            ...(input.description === undefined ? {} : { description: input.description }),
            ...(input.isActive === undefined ? {} : { isActive: input.isActive }),
          },
          select: adminCategorySelect,
        });
        await invalidateCacheNamespace(cache, cacheNamespaces.catalog);
        return updated;
      } catch (error) {
        if (isPrismaCode(error, "P2002")) throw duplicateCategory();
        throw error;
      }
    },
    async deleteCategory(categoryId: string) {
      const prisma = dependencies.getPrismaClient();
      await serializable(prisma, async (transaction) => {
        const category = await transaction.serviceCategory.findFirst({
          where: { id: categoryId, deletedAt: null },
          select: { id: true },
        });
        if (!category) throw notFound("category");
        const serviceCount = await transaction.service.count({ where: { categoryId } });
        if (serviceCount > 0) {
          throw conflict(
            "This category is referenced by services. Deactivate it instead of deleting it.",
            "CATEGORY_IN_USE",
          );
        }
        await transaction.serviceCategory.update({
          where: { id: categoryId },
          data: { isActive: false, deletedAt: new Date() },
          select: { id: true },
        });
      });
      await invalidateCacheNamespace(cache, cacheNamespaces.catalog);
    },
    async createService(input: NewService) {
      const prisma = dependencies.getPrismaClient();
      try {
        const created = await serializable(prisma, async (transaction) => {
          const category = await transaction.serviceCategory.findFirst({
            where: { id: input.categoryId, deletedAt: null },
            select: { id: true, slug: true },
          });
          if (!category) {
            throw new AppError("The selected category is invalid.", 400, "INVALID_CATEGORY");
          }
          const slug = input.slug ?? generatedSlug(`${category.slug}-${input.name}`, 180);
          const duplicate = await transaction.service.findFirst({
            where: {
              categoryId: input.categoryId,
              name: { equals: input.name, mode: "insensitive" },
            },
            select: { id: true },
          });
          if (duplicate) throw duplicateService();
          return transaction.service.create({
            data: {
              categoryId: input.categoryId,
              name: input.name,
              slug,
              description: input.description ?? null,
              basePrice: new Prisma.Decimal(input.basePrice),
              currency: input.currency,
              estimatedDurationMinutes: input.estimatedDurationMinutes,
              ...(input.isActive === undefined ? {} : { isActive: input.isActive }),
            },
            select: adminServiceSelect,
          });
        });
        await invalidateCacheNamespace(cache, cacheNamespaces.catalog);
        return created;
      } catch (error) {
        if (isPrismaCode(error, "P2002")) throw duplicateService();
        throw error;
      }
    },
    async listAdminServices(query: ServiceListQuery) {
      const where: Prisma.ServiceWhereInput = {
        deletedAt: null,
        ...(query.categoryId ? { categoryId: query.categoryId } : {}),
        ...(query.isActive === undefined ? {} : { isActive: query.isActive }),
        ...(query.search
          ? {
              OR: [
                { name: { contains: query.search, mode: "insensitive" } },
                { description: { contains: query.search, mode: "insensitive" } },
              ],
            }
          : {}),
      };
      const prisma = dependencies.getPrismaClient();
      const [items, totalItems] = await Promise.all([
        prisma.service.findMany({
          where,
          select: adminServiceSelect,
          orderBy: serviceOrderBy(query),
          skip: (query.page - 1) * query.pageSize,
          take: query.pageSize,
        }),
        prisma.service.count({ where }),
      ]);
      return { items, page: query.page, pageSize: query.pageSize, totalItems };
    },
    async getAdminService(serviceId: string) {
      const service = await dependencies.getPrismaClient().service.findFirst({
        where: { id: serviceId, deletedAt: null },
        select: adminServiceSelect,
      });
      if (!service) throw notFound("service");
      return service;
    },
    async updateService(serviceId: string, input: ServiceUpdate) {
      const prisma = dependencies.getPrismaClient();
      const current = await prisma.service.findFirst({
        where: { id: serviceId, deletedAt: null },
        select: { id: true, categoryId: true, name: true, slug: true },
      });
      if (!current) throw notFound("service");

      const categoryId = input.categoryId ?? current.categoryId;
      const category = await prisma.serviceCategory.findFirst({
        where: { id: categoryId, deletedAt: null },
        select: { id: true, slug: true },
      });
      if (!category)
        throw new AppError("The selected category is invalid.", 400, "INVALID_CATEGORY");

      if (categoryId !== current.categoryId) {
        const [requestCount, workOrderCount] = await Promise.all([
          prisma.serviceRequest.count({ where: { serviceId } }),
          prisma.workOrder.count({ where: { serviceId } }),
        ]);
        if (requestCount > 0 || workOrderCount > 0) {
          throw conflict(
            "A service with request or work-order history cannot be moved to another category.",
            "SERVICE_HISTORY_EXISTS",
          );
        }
      }

      const name = input.name ?? current.name;
      const slug =
        input.slug ??
        (input.name || categoryId !== current.categoryId
          ? generatedSlug(`${category.slug}-${name}`, 180)
          : current.slug);
      try {
        const duplicate = await prisma.service.findFirst({
          where: {
            id: { not: serviceId },
            OR: [{ slug }, { categoryId, name: { equals: name, mode: "insensitive" } }],
          },
          select: { id: true },
        });
        if (duplicate) throw duplicateService();
        const updated = await prisma.service.update({
          where: { id: serviceId },
          data: {
            ...(input.categoryId === undefined ? {} : { categoryId }),
            ...(input.name === undefined ? {} : { name }),
            ...(input.slug === undefined &&
            input.name === undefined &&
            categoryId === current.categoryId
              ? {}
              : { slug }),
            ...(input.description === undefined ? {} : { description: input.description }),
            ...(input.basePrice === undefined
              ? {}
              : { basePrice: new Prisma.Decimal(input.basePrice) }),
            ...(input.currency === undefined ? {} : { currency: input.currency }),
            ...(input.estimatedDurationMinutes === undefined
              ? {}
              : { estimatedDurationMinutes: input.estimatedDurationMinutes }),
            ...(input.isActive === undefined ? {} : { isActive: input.isActive }),
          },
          select: adminServiceSelect,
        });
        await invalidateCacheNamespace(cache, cacheNamespaces.catalog);
        return updated;
      } catch (error) {
        if (isPrismaCode(error, "P2002")) throw duplicateService();
        throw error;
      }
    },
    async updateServiceStatus(serviceId: string, isActive: boolean) {
      const result = await dependencies.getPrismaClient().service.updateMany({
        where: { id: serviceId, deletedAt: null },
        data: { isActive },
      });
      if (result.count !== 1) throw notFound("service");
      await invalidateCacheNamespace(cache, cacheNamespaces.catalog);
      return this.getAdminService(serviceId);
    },
    async deleteService(serviceId: string) {
      const result = await dependencies.getPrismaClient().service.updateMany({
        where: { id: serviceId, deletedAt: null },
        data: { isActive: false, deletedAt: new Date() },
      });
      if (result.count !== 1) throw notFound("service");
      await invalidateCacheNamespace(cache, cacheNamespaces.catalog);
    },
    async listDiscoveryCategories(query: DiscoveryCategoryQuery) {
      return getOrSetCache(
        cache,
        cacheNamespaces.catalog,
        "categories",
        {
          page: query.page,
          pageSize: query.pageSize,
          search: query.search,
          sortBy: query.sortBy,
          sortOrder: query.sortOrder,
        },
        cacheTtlSeconds.publicCategories,
        async () => {
          const where: Prisma.ServiceCategoryWhereInput = {
            isActive: true,
            deletedAt: null,
            ...(query.search ? { name: { contains: query.search, mode: "insensitive" } } : {}),
          };
          const prisma = dependencies.getPrismaClient();
          const [items, totalItems] = await Promise.all([
            prisma.serviceCategory.findMany({
              where,
              select: publicCategorySelect,
              orderBy: categoryOrderBy(query),
              skip: (query.page - 1) * query.pageSize,
              take: query.pageSize,
            }),
            prisma.serviceCategory.count({ where }),
          ]);
          return { items, page: query.page, pageSize: query.pageSize, totalItems };
        },
      );
    },
    async listDiscoveryServices(query: DiscoveryServiceQuery) {
      return getOrSetCache(
        cache,
        cacheNamespaces.catalog,
        "services",
        {
          page: query.page,
          pageSize: query.pageSize,
          categoryId: query.categoryId,
          search: query.search,
          sortBy: query.sortBy,
          sortOrder: query.sortOrder,
        },
        cacheTtlSeconds.publicServices,
        async () => {
          const where: Prisma.ServiceWhereInput = {
            isActive: true,
            deletedAt: null,
            category: { is: { isActive: true, deletedAt: null } },
            ...(query.categoryId ? { categoryId: query.categoryId } : {}),
            ...(query.search
              ? {
                  OR: [
                    { name: { contains: query.search, mode: "insensitive" } },
                    { description: { contains: query.search, mode: "insensitive" } },
                    {
                      category: {
                        is: { name: { contains: query.search, mode: "insensitive" } },
                      },
                    },
                  ],
                }
              : {}),
          };
          const prisma = dependencies.getPrismaClient();
          const [items, totalItems] = await Promise.all([
            prisma.service.findMany({
              where,
              select: publicServiceSelect,
              orderBy: serviceOrderBy(query),
              skip: (query.page - 1) * query.pageSize,
              take: query.pageSize,
            }),
            prisma.service.count({ where }),
          ]);
          return { items, page: query.page, pageSize: query.pageSize, totalItems };
        },
      );
    },
    async getDiscoveryService(serviceId: string) {
      return getOrSetCache(
        cache,
        cacheNamespaces.catalog,
        "service",
        { serviceId },
        cacheTtlSeconds.publicServiceDetail,
        async () => {
          const service = await dependencies.getPrismaClient().service.findFirst({
            where: {
              id: serviceId,
              isActive: true,
              deletedAt: null,
              category: { is: { isActive: true, deletedAt: null } },
            },
            select: publicServiceSelect,
          });
          if (!service) throw notFound("service");
          return service;
        },
      );
    },
  };
}

export const serviceManagementService = createServiceManagementService({ getPrismaClient });
