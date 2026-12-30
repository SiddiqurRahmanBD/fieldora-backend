import { z } from "zod";

export const demoLoginSchema = z
  .object({
    role: z.enum(["CUSTOMER", "TECHNICIAN", "ADMIN"]),
  })
  .strict();

export type DemoLoginInput = z.output<typeof demoLoginSchema>;
