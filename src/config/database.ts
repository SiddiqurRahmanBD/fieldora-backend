import { env } from "./env.js";

/** Reports configuration only. It deliberately does not open a database connection. */
export function isDatabaseConfigured(): boolean {
  return Boolean(env.DATABASE_URL);
}
