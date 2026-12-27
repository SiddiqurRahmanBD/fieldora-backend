import "dotenv/config";
import { pathToFileURL } from "node:url";
import { Prisma, PrismaClient } from "@prisma/client";
import { hashPassword } from "../modules/auth/password.js";
import { registerCustomerSchema } from "../modules/auth/registration.schema.js";

export interface SeedEnv {
  DATABASE_URL?: string | undefined;
  SEED_ADMIN_EMAIL?: string | undefined;
  SEED_ADMIN_PASSWORD?: string | undefined;
  SEED_ADMIN_FIRST_NAME?: string | undefined;
  SEED_ADMIN_LAST_NAME?: string | undefined;
}

export interface SeedAdminConfig {
  email: string;
  password: string;
  firstName: string;
  lastName: string;
}

export interface SeedPrismaClient {
  user: Pick<PrismaClient["user"], "upsert">;
  serviceCategory: Pick<PrismaClient["serviceCategory"], "upsert">;
  service: Pick<PrismaClient["service"], "upsert">;
}

export interface SeedDependencies {
  prisma: SeedPrismaClient;
  hashPassword: (password: string) => Promise<string>;
}

export const defaultCategories = [
  {
    name: "HVAC",
    slug: "hvac",
    description: "Heating, ventilation, and air conditioning maintenance and repair.",
  },
  {
    name: "Plumbing",
    slug: "plumbing",
    description: "Leak detection, pipe repair, drain clearing, and fixture installation.",
  },
  {
    name: "Electrical",
    slug: "electrical",
    description: "Wiring inspection, breaker repair, lighting, and outlet installation.",
  },
] as const;

export const defaultServices = [
  {
    categorySlug: "hvac",
    name: "AC Tune-Up",
    slug: "ac-tune-up",
    description: "Seasonal inspection, coil cleaning, and refrigerant pressure check.",
    basePrice: new Prisma.Decimal("89.00"),
    currency: "USD",
    estimatedDurationMinutes: 60,
  },
  {
    categorySlug: "plumbing",
    name: "Leak Repair",
    slug: "leak-repair",
    description: "Diagnose and repair residential pipe or faucet leaks.",
    basePrice: new Prisma.Decimal("110.00"),
    currency: "USD",
    estimatedDurationMinutes: 90,
  },
  {
    categorySlug: "electrical",
    name: "Outlet Installation",
    slug: "outlet-installation",
    description: "Install or replace standard and GFCI electrical outlets.",
    basePrice: new Prisma.Decimal("95.00"),
    currency: "USD",
    estimatedDurationMinutes: 60,
  },
] as const;

export function parseSeedAdminConfig(env: SeedEnv): SeedAdminConfig {
  const email = env.SEED_ADMIN_EMAIL?.trim();
  const password = env.SEED_ADMIN_PASSWORD;
  const firstName = env.SEED_ADMIN_FIRST_NAME?.trim() || "Demo";
  const lastName = env.SEED_ADMIN_LAST_NAME?.trim() || "Admin";

  if (!email || !password) {
    throw new Error(
      "SEED_ADMIN_EMAIL and SEED_ADMIN_PASSWORD environment variables are required to run seed.",
    );
  }

  const parsed = registerCustomerSchema.safeParse({
    name: `${firstName} ${lastName}`.trim(),
    email,
    password,
  });
  if (!parsed.success) {
    const details = parsed.error.issues
      .map((issue) => `${issue.path.join(".") || "input"}: ${issue.message}`)
      .join("; ");
    throw new Error(`Invalid seed admin configuration (${details}).`);
  }

  return {
    email: parsed.data.email,
    password: parsed.data.password,
    firstName: parsed.data.firstName,
    lastName: parsed.data.lastName,
  };
}

export async function runSeed(dependencies: SeedDependencies, config: SeedAdminConfig) {
  const { prisma } = dependencies;
  const passwordHash = await dependencies.hashPassword(config.password);

  const admin = await prisma.user.upsert({
    where: { email: config.email },
    update: {},
    create: {
      email: config.email,
      passwordHash,
      firstName: config.firstName,
      lastName: config.lastName,
      role: "ADMIN",
      status: "ACTIVE",
      emailVerified: true,
    },
    select: { id: true, email: true, role: true },
  });

  const categoryIds = new Map<string, string>();
  for (const category of defaultCategories) {
    const record = await prisma.serviceCategory.upsert({
      where: { slug: category.slug },
      update: {
        description: category.description,
        isActive: true,
        deletedAt: null,
      },
      create: {
        name: category.name,
        slug: category.slug,
        description: category.description,
        isActive: true,
      },
      select: { id: true, slug: true },
    });
    categoryIds.set(record.slug, record.id);
  }

  let servicesSeeded = 0;
  for (const service of defaultServices) {
    const categoryId = categoryIds.get(service.categorySlug);
    if (!categoryId) continue;
    await prisma.service.upsert({
      where: { slug: service.slug },
      update: {
        description: service.description,
        basePrice: service.basePrice,
        currency: service.currency,
        estimatedDurationMinutes: service.estimatedDurationMinutes,
        isActive: true,
        deletedAt: null,
      },
      create: {
        categoryId,
        name: service.name,
        slug: service.slug,
        description: service.description,
        basePrice: service.basePrice,
        currency: service.currency,
        estimatedDurationMinutes: service.estimatedDurationMinutes,
        isActive: true,
      },
      select: { id: true },
    });
    servicesSeeded += 1;
  }

  return {
    admin,
    categoriesSeeded: categoryIds.size,
    servicesSeeded,
  };
}

function hasValidDatabaseUrl(value: string | undefined): value is string {
  if (!value) return false;
  try {
    const url = new URL(value);
    return (
      (url.protocol === "postgresql:" || url.protocol === "postgres:") &&
      url.hostname.length > 0 &&
      url.pathname.length > 1
    );
  } catch {
    return false;
  }
}

async function main(): Promise<void> {
  if (!hasValidDatabaseUrl(process.env.DATABASE_URL)) {
    process.stderr.write("DATABASE_URL must be a valid PostgreSQL URL before running seed.\n");
    process.exitCode = 1;
    return;
  }

  const config = parseSeedAdminConfig({
    DATABASE_URL: process.env.DATABASE_URL,
    SEED_ADMIN_EMAIL: process.env.SEED_ADMIN_EMAIL,
    SEED_ADMIN_PASSWORD: process.env.SEED_ADMIN_PASSWORD,
    SEED_ADMIN_FIRST_NAME: process.env.SEED_ADMIN_FIRST_NAME,
    SEED_ADMIN_LAST_NAME: process.env.SEED_ADMIN_LAST_NAME,
  });
  const prisma = new PrismaClient();
  try {
    const result = await runSeed({ prisma, hashPassword }, config);
    process.stdout.write(
      `Seed completed: admin=${result.admin.email} (${result.admin.role}), categories=${result.categoriesSeeded}, services=${result.servicesSeeded}\n`,
    );
  } finally {
    await prisma.$disconnect();
  }
}

const isDirectExecution =
  process.argv[1] !== undefined && import.meta.url === pathToFileURL(process.argv[1]).href;

if (isDirectExecution) {
  main().catch((error: unknown) => {
    process.stderr.write(`${error instanceof Error ? error.message : "Seed failed."}\n`);
    process.exitCode = 1;
  });
}
