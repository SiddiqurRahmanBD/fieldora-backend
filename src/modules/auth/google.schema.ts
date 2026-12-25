import { z } from "zod";

export const googleLoginSchema = z
  .object({
    idToken: z
      .string()
      .trim()
      .min(1, "Google ID token is required.")
      .max(16_384, "Google ID token is too long."),
  })
  .strict();

export type GoogleLoginInput = z.output<typeof googleLoginSchema>;

export const googleLinkSchema = z
  .object({
    idToken: z
      .string()
      .trim()
      .min(1, "Google ID token is required.")
      .max(16_384, "Google ID token is too long."),
    currentPassword: z.string().min(1, "Current password is required.").max(128),
  })
  .strict();

export type GoogleLinkInput = z.output<typeof googleLinkSchema>;
