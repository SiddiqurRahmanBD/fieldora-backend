import { PrismaClient } from "@prisma/client";

let prismaClient: PrismaClient | undefined;

/** Lazily creates a reusable client; it does not connect until a query or $connect is called. */
export function getPrismaClient(): PrismaClient {
  prismaClient ??= new PrismaClient();
  return prismaClient;
}
