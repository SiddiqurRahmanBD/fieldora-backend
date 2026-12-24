import { z } from "zod";
import { normalizedEmailSchema } from "./registration.schema.js";

export const loginSchema = z
  .object({
    email: normalizedEmailSchema,
    password: z.string().min(1, "Password is required."),
  })
  .strict();

export type LoginInput = z.output<typeof loginSchema>;
