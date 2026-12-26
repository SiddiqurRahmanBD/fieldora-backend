import "dotenv/config";
import { stdin, stdout } from "node:process";
import { createInterface } from "node:readline/promises";
import { PrismaClient } from "@prisma/client";
import { createAdminProvisioningService } from "../modules/auth/admin-provisioning.service.js";
import { hashPassword } from "../modules/auth/password.js";
import { registerCustomerSchema } from "../modules/auth/registration.schema.js";
import { AppError } from "../shared/errors/app-error.js";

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

async function ask(prompt: string): Promise<string> {
  const interface_ = createInterface({ input: stdin, output: stdout });
  try {
    return (await interface_.question(prompt)).trim();
  } finally {
    interface_.close();
  }
}

async function askHidden(prompt: string): Promise<string> {
  if (!stdin.isTTY || typeof stdin.setRawMode !== "function") {
    throw new Error("Hidden password input requires an interactive terminal.");
  }

  stdout.write(prompt);
  stdin.setRawMode(true);
  stdin.setEncoding("utf8");
  stdin.resume();

  let value = "";
  let resolveInput: () => void = () => {};
  let rejectInput: () => void = () => {};
  const onData = (chunk: string | Buffer) => {
    const text = typeof chunk === "string" ? chunk : chunk.toString("utf8");
    for (const character of text) {
      if (character === "\u0003" || character === "\u0004") {
        rejectInput();
        return;
      }
      if (character === "\r" || character === "\n") {
        resolveInput();
        return;
      }
      if (character === "\u0008" || character === "\u007f") {
        value = value.slice(0, -1);
        continue;
      }
      if (character >= " ") value += character;
    }
  };

  try {
    return await new Promise<string>((resolve, reject) => {
      resolveInput = () => resolve(value);
      rejectInput = () => reject(new Error("Admin provisioning was cancelled."));
      stdin.on("data", onData);
    });
  } finally {
    stdin.off("data", onData);
    stdin.setRawMode(false);
    stdout.write("\n");
  }
}

async function run(): Promise<void> {
  if (!hasValidDatabaseUrl(process.env.DATABASE_URL)) {
    stderr(
      "DATABASE_URL must contain a valid PostgreSQL connection URL before provisioning can start.",
    );
    process.exitCode = 1;
    return;
  }

  let prisma: PrismaClient | undefined;
  try {
    const name = await ask("Admin name: ");
    const email = await ask("Admin email: ");
    const password = await askHidden("Admin password (input hidden): ");
    const confirmation = await askHidden("Confirm password (input hidden): ");

    if (password !== confirmation) {
      stderr("The passwords did not match. No account was created.");
      process.exitCode = 1;
      return;
    }

    const validation = registerCustomerSchema.safeParse({ name, email, password });
    if (!validation.success) {
      stderr("Admin details are invalid:");
      for (const issue of validation.error.issues) {
        const field =
          issue.path[0] === "name" || issue.path[0] === "email" || issue.path[0] === "password"
            ? issue.path[0]
            : "input";
        stderr(`- ${field}: ${issue.message}`);
      }
      process.exitCode = 1;
      return;
    }

    const client = new PrismaClient();
    prisma = client;
    const service = createAdminProvisioningService({
      getPrismaClient: () => client,
      hashPassword,
    });
    const admin = await service.provision({ name, email, password });
    stdout.write(
      `Initial administrator provisioned: ${admin.name} <${admin.email}> (${admin.id})\n`,
    );
    stdout.write(
      "Store the login details privately. The password is not displayed or saved by this command.\n",
    );
  } catch (error) {
    if (error instanceof AppError) {
      stderr(`${error.message}`);
      if (error.errors.length > 0) {
        for (const detail of error.errors) stderr(`- ${detail.field}: ${detail.message}`);
      }
    } else if (
      error instanceof Error &&
      error.message === "Hidden password input requires an interactive terminal."
    ) {
      stderr(error.message);
    } else if (error instanceof Error && error.message === "Admin provisioning was cancelled.") {
      stderr(error.message);
    } else {
      stderr(
        "Admin provisioning failed. Check database availability and retry only after confirming whether an Admin account exists.",
      );
    }
    process.exitCode = 1;
  } finally {
    if (prisma) {
      try {
        await prisma.$disconnect();
      } catch {
        stderr("The database client could not disconnect cleanly.");
        process.exitCode = 1;
      }
    }
  }
}

function stderr(message: string): void {
  process.stderr.write(`${message}\n`);
}

await run();
