import "dotenv/config";
import { pathToFileURL } from "node:url";
import { Prisma, PrismaClient, type UserRole } from "@prisma/client";
import { hashPassword } from "../modules/auth/password.js";
import { registerCustomerSchema } from "../modules/auth/registration.schema.js";

export interface SeedEnv {
  DATABASE_URL?: string | undefined;
  SEED_ADMIN_EMAIL?: string | undefined;
  SEED_ADMIN_PASSWORD?: string | undefined;
  SEED_ADMIN_FIRST_NAME?: string | undefined;
  SEED_ADMIN_LAST_NAME?: string | undefined;
  SEED_TECHNICIAN_EMAIL?: string | undefined;
  SEED_TECHNICIAN_PASSWORD?: string | undefined;
  SEED_TECHNICIAN_FIRST_NAME?: string | undefined;
  SEED_TECHNICIAN_LAST_NAME?: string | undefined;
  SEED_CUSTOMER_EMAIL?: string | undefined;
  SEED_CUSTOMER_PASSWORD?: string | undefined;
  SEED_CUSTOMER_FIRST_NAME?: string | undefined;
  SEED_CUSTOMER_LAST_NAME?: string | undefined;
}

export interface SeedAccountConfig {
  role: UserRole;
  email: string;
  password: string;
  firstName: string;
  lastName: string;
}

export interface SeedAdminConfig {
  email: string;
  password: string;
  firstName: string;
  lastName: string;
}

export interface SeedAllConfig {
  admin: SeedAdminConfig;
  technician?: SeedAccountConfig | undefined;
  customer?: SeedAccountConfig | undefined;
}

export interface SeedPrismaClient {
  user: Pick<PrismaClient["user"], "upsert">;
  customerProfile?: Pick<PrismaClient["customerProfile"], "upsert"> | undefined;
  technicianProfile?: Pick<PrismaClient["technicianProfile"], "upsert"> | undefined;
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

function parseAccountConfig(input: {
  role: UserRole;
  label: string;
  email: string | undefined;
  password: string | undefined;
  firstName: string | undefined;
  lastName: string | undefined;
  defaultLastName: string;
  required: boolean;
}): SeedAccountConfig | undefined {
  const email = input.email?.trim();
  const password = input.password;
  if (!email && !password) {
    if (input.required) {
      throw new Error(
        `SEED_${input.label}_EMAIL and SEED_${input.label}_PASSWORD environment variables are required to run seed.`,
      );
    }
    return undefined;
  }
  if (!email || !password) {
    throw new Error(
      `SEED_${input.label}_EMAIL and SEED_${input.label}_PASSWORD must both be set when configuring the ${input.role} demo account.`,
    );
  }
  const firstName = input.firstName?.trim() || "Demo";
  const lastName = input.lastName?.trim() || input.defaultLastName;
  const parsed = registerCustomerSchema.safeParse({
    name: `${firstName} ${lastName}`.trim(),
    email,
    password,
  });
  if (!parsed.success) {
    const details = parsed.error.issues
      .map((issue) => `${issue.path.join(".") || "input"}: ${issue.message}`)
      .join("; ");
    throw new Error(`Invalid seed ${input.role.toLowerCase()} configuration (${details}).`);
  }
  return {
    role: input.role,
    email: parsed.data.email,
    password: parsed.data.password,
    firstName: parsed.data.firstName,
    lastName: parsed.data.lastName,
  };
}

export function parseSeedAdminConfig(env: SeedEnv): SeedAdminConfig {
  const account = parseAccountConfig({
    role: "ADMIN",
    label: "ADMIN",
    email: env.SEED_ADMIN_EMAIL,
    password: env.SEED_ADMIN_PASSWORD,
    firstName: env.SEED_ADMIN_FIRST_NAME,
    lastName: env.SEED_ADMIN_LAST_NAME,
    defaultLastName: "Admin",
    required: true,
  });
  if (!account) {
    throw new Error(
      "SEED_ADMIN_EMAIL and SEED_ADMIN_PASSWORD environment variables are required to run seed.",
    );
  }
  return {
    email: account.email,
    password: account.password,
    firstName: account.firstName,
    lastName: account.lastName,
  };
}

export function parseSeedConfig(env: SeedEnv): SeedAllConfig {
  const admin = parseSeedAdminConfig(env);
  const technician = parseAccountConfig({
    role: "TECHNICIAN",
    label: "TECHNICIAN",
    email: env.SEED_TECHNICIAN_EMAIL,
    password: env.SEED_TECHNICIAN_PASSWORD,
    firstName: env.SEED_TECHNICIAN_FIRST_NAME,
    lastName: env.SEED_TECHNICIAN_LAST_NAME,
    defaultLastName: "Technician",
    required: false,
  });
  const customer = parseAccountConfig({
    role: "CUSTOMER",
    label: "CUSTOMER",
    email: env.SEED_CUSTOMER_EMAIL,
    password: env.SEED_CUSTOMER_PASSWORD,
    firstName: env.SEED_CUSTOMER_FIRST_NAME,
    lastName: env.SEED_CUSTOMER_LAST_NAME,
    defaultLastName: "Customer",
    required: false,
  });
  return { admin, technician, customer };
}

async function seedDemoUser(
  dependencies: SeedDependencies,
  account: SeedAccountConfig,
): Promise<{ id: string; email: string; role: UserRole }> {
  const { prisma } = dependencies;
  const passwordHash = await dependencies.hashPassword(account.password);

  const user = await prisma.user.upsert({
    where: { email: account.email },
    update: {},
    create: {
      email: account.email,
      passwordHash,
      firstName: account.firstName,
      lastName: account.lastName,
      role: account.role,
      status: "ACTIVE",
      emailVerified: true,
    },
    select: { id: true, email: true, role: true },
  });

  if (account.role === "CUSTOMER" && prisma.customerProfile) {
    await prisma.customerProfile.upsert({
      where: { userId: user.id },
      update: {},
      create: { userId: user.id },
      select: { id: true },
    });
  }

  if (account.role === "TECHNICIAN" && prisma.technicianProfile) {
    await prisma.technicianProfile.upsert({
      where: { userId: user.id },
      update: {},
      create: {
        userId: user.id,
        bio: "Fieldora demo service technician.",
        experienceYears: 5,
        hourlyRate: new Prisma.Decimal("75.00"),
        isAvailable: true,
      },
      select: { id: true },
    });
  }

  return user;
}

export async function runSeed(
  dependencies: SeedDependencies,
  config: SeedAdminConfig | SeedAllConfig,
) {
  const { prisma } = dependencies;
  const normalized: SeedAllConfig = "admin" in config ? config : { admin: config };

  const admin = await seedDemoUser(dependencies, {
    role: "ADMIN",
    email: normalized.admin.email,
    password: normalized.admin.password,
    firstName: normalized.admin.firstName,
    lastName: normalized.admin.lastName,
  });

  const technician = normalized.technician
    ? await seedDemoUser(dependencies, normalized.technician)
    : null;

  const customer = normalized.customer
    ? await seedDemoUser(dependencies, normalized.customer)
    : null;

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
    technician,
    customer,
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

  const config = parseSeedConfig({
    DATABASE_URL: process.env.DATABASE_URL,
    SEED_ADMIN_EMAIL: process.env.SEED_ADMIN_EMAIL,
    SEED_ADMIN_PASSWORD: process.env.SEED_ADMIN_PASSWORD,
    SEED_ADMIN_FIRST_NAME: process.env.SEED_ADMIN_FIRST_NAME,
    SEED_ADMIN_LAST_NAME: process.env.SEED_ADMIN_LAST_NAME,
    SEED_TECHNICIAN_EMAIL: process.env.SEED_TECHNICIAN_EMAIL,
    SEED_TECHNICIAN_PASSWORD: process.env.SEED_TECHNICIAN_PASSWORD,
    SEED_TECHNICIAN_FIRST_NAME: process.env.SEED_TECHNICIAN_FIRST_NAME,
    SEED_TECHNICIAN_LAST_NAME: process.env.SEED_TECHNICIAN_LAST_NAME,
    SEED_CUSTOMER_EMAIL: process.env.SEED_CUSTOMER_EMAIL,
    SEED_CUSTOMER_PASSWORD: process.env.SEED_CUSTOMER_PASSWORD,
    SEED_CUSTOMER_FIRST_NAME: process.env.SEED_CUSTOMER_FIRST_NAME,
    SEED_CUSTOMER_LAST_NAME: process.env.SEED_CUSTOMER_LAST_NAME,
  });
  const prisma = new PrismaClient();
  try {
    const result = await runSeed({ prisma, hashPassword }, config);
    const accounts = [
      `admin=${result.admin.email} (${result.admin.role})`,
      ...(result.technician
        ? [`technician=${result.technician.email} (${result.technician.role})`]
        : []),
      ...(result.customer ? [`customer=${result.customer.email} (${result.customer.role})`] : []),
    ].join(", ");
    process.stdout.write(
      `Seed completed: ${accounts}, categories=${result.categoriesSeeded}, services=${result.servicesSeeded}\n`,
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
