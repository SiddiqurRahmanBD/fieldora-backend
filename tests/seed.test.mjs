import assert from "node:assert/strict";
import { test } from "node:test";
import {
  defaultCategories,
  defaultServices,
  parseSeedAdminConfig,
  parseSeedConfig,
  runSeed,
} from "../dist/scripts/seed.js";

function createMockSeedPrisma() {
  const users = new Map();
  const customerProfiles = new Map();
  const technicianProfiles = new Map();
  const categories = new Map();
  const services = new Map();
  let seq = 0;

  return {
    users,
    customerProfiles,
    technicianProfiles,
    categories,
    services,
    user: {
      async upsert(args) {
        const existing = users.get(args.where.email);
        if (existing) return { id: existing.id, email: existing.email, role: existing.role };
        seq += 1;
        const created = { id: `user-${seq}`, ...args.create };
        users.set(created.email, created);
        return { id: created.id, email: created.email, role: created.role };
      },
    },
    customerProfile: {
      async upsert(args) {
        const existing = customerProfiles.get(args.where.userId);
        if (existing) return { id: existing.id };
        seq += 1;
        const created = { id: `cust-${seq}`, ...args.create };
        customerProfiles.set(created.userId, created);
        return { id: created.id };
      },
    },
    technicianProfile: {
      async upsert(args) {
        const existing = technicianProfiles.get(args.where.userId);
        if (existing) return { id: existing.id };
        seq += 1;
        const created = { id: `tech-${seq}`, ...args.create };
        technicianProfiles.set(created.userId, created);
        return { id: created.id };
      },
    },
    serviceCategory: {
      async upsert(args) {
        const existing = categories.get(args.where.slug);
        if (existing) {
          Object.assign(existing, args.update);
          return { id: existing.id, slug: existing.slug };
        }
        seq += 1;
        const created = { id: `cat-${seq}`, ...args.create };
        categories.set(created.slug, created);
        return { id: created.id, slug: created.slug };
      },
    },
    service: {
      async upsert(args) {
        const existing = services.get(args.where.slug);
        if (existing) {
          Object.assign(existing, args.update);
          return { id: existing.id };
        }
        seq += 1;
        const created = { id: `svc-${seq}`, ...args.create };
        services.set(created.slug, created);
        return { id: created.id };
      },
    },
  };
}

test("parseSeedAdminConfig requires env credentials and enforces password policy", () => {
  assert.throws(() => parseSeedAdminConfig({}), /SEED_ADMIN_EMAIL and SEED_ADMIN_PASSWORD/);
  assert.throws(
    () =>
      parseSeedAdminConfig({
        SEED_ADMIN_EMAIL: "admin@example.com",
        SEED_ADMIN_PASSWORD: "weak",
      }),
    /Invalid seed admin configuration/,
  );

  const parsed = parseSeedAdminConfig({
    SEED_ADMIN_EMAIL: "  ADMIN@Example.com ",
    SEED_ADMIN_PASSWORD: "StrongPassword123!",
  });
  assert.equal(parsed.email, "admin@example.com");
  assert.equal(parsed.firstName, "Demo");
  assert.equal(parsed.lastName, "Admin");
});

test("runSeed hashes admin password, seeds reference data, and is idempotent", async () => {
  const prisma = createMockSeedPrisma();
  const config = parseSeedAdminConfig({
    SEED_ADMIN_EMAIL: "demo.admin@fieldora.local",
    SEED_ADMIN_PASSWORD: "StrongPassword123!",
    SEED_ADMIN_FIRST_NAME: "Fieldora",
    SEED_ADMIN_LAST_NAME: "Admin",
  });

  const first = await runSeed(
    {
      prisma,
      hashPassword: async (password) => `argon2id:${password}`,
    },
    config,
  );
  assert.equal(first.admin.role, "ADMIN");
  assert.equal(first.categoriesSeeded, defaultCategories.length);
  assert.equal(first.servicesSeeded, defaultServices.length);

  const storedAdmin = prisma.users.get("demo.admin@fieldora.local");
  assert.equal(storedAdmin.passwordHash, "argon2id:StrongPassword123!");
  assert.notEqual(storedAdmin.passwordHash, "StrongPassword123!");
  assert.equal(storedAdmin.emailVerified, true);

  // Second run must be idempotent and never duplicate records.
  const second = await runSeed(
    {
      prisma,
      hashPassword: async () => "should-not-overwrite",
    },
    config,
  );
  assert.equal(second.admin.id, first.admin.id);
  assert.equal(prisma.users.size, 1);
  assert.equal(prisma.categories.size, defaultCategories.length);
  assert.equal(prisma.services.size, defaultServices.length);
  assert.equal(
    prisma.users.get("demo.admin@fieldora.local").passwordHash,
    "argon2id:StrongPassword123!",
  );
});

test("parseSeedConfig and runSeed seed ADMIN, TECHNICIAN, and CUSTOMER profiles idempotently", async () => {
  const prisma = createMockSeedPrisma();
  const config = parseSeedConfig({
    SEED_ADMIN_EMAIL: "demo.admin@fieldora.local",
    SEED_ADMIN_PASSWORD: "StrongPassword123!",
    SEED_TECHNICIAN_EMAIL: "demo.tech@fieldora.local",
    SEED_TECHNICIAN_PASSWORD: "StrongPassword123!",
    SEED_CUSTOMER_EMAIL: "demo.customer@fieldora.local",
    SEED_CUSTOMER_PASSWORD: "StrongPassword123!",
  });

  const first = await runSeed(
    {
      prisma,
      hashPassword: async (password) => `argon2id:${password}`,
    },
    config,
  );
  assert.equal(first.admin.role, "ADMIN");
  assert.equal(first.technician?.role, "TECHNICIAN");
  assert.equal(first.customer?.role, "CUSTOMER");
  assert.equal(prisma.users.size, 3);
  assert.equal(prisma.technicianProfiles.size, 1);
  assert.equal(prisma.customerProfiles.size, 1);

  await runSeed(
    {
      prisma,
      hashPassword: async () => "should-not-overwrite",
    },
    config,
  );
  assert.equal(prisma.users.size, 3);
  assert.equal(prisma.technicianProfiles.size, 1);
  assert.equal(prisma.customerProfiles.size, 1);
});
