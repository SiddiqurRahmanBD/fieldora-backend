import { z } from "zod";

const fullNameSchema = z
  .string()
  .trim()
  .min(2, "Name must contain at least 2 characters.")
  .max(201, "Name is too long.")
  .superRefine((name, context) => {
    const [firstName = "", ...lastNameParts] = name.split(/\s+/);
    const lastName = lastNameParts.join(" ");

    if (firstName.length > 100) {
      context.addIssue({
        code: z.ZodIssueCode.custom,
        message: "First name must be 100 characters or fewer.",
      });
    }
    if (lastName.length > 100) {
      context.addIssue({
        code: z.ZodIssueCode.custom,
        message: "Last name must be 100 characters or fewer.",
      });
    }
  });

export const passwordSchema = z
  .string()
  .min(12, "Password must be at least 12 characters.")
  .max(128, "Password must be 128 characters or fewer.")
  .superRefine((password, context) => {
    if (!/[a-z]/.test(password)) {
      context.addIssue({
        code: z.ZodIssueCode.custom,
        message: "Password must contain a lowercase letter.",
      });
    }
    if (!/[A-Z]/.test(password)) {
      context.addIssue({
        code: z.ZodIssueCode.custom,
        message: "Password must contain an uppercase letter.",
      });
    }
    if (!/\d/.test(password)) {
      context.addIssue({
        code: z.ZodIssueCode.custom,
        message: "Password must contain a number.",
      });
    }
    if (!/[^A-Za-z0-9]/.test(password)) {
      context.addIssue({
        code: z.ZodIssueCode.custom,
        message: "Password must contain a special character.",
      });
    }
  });

export const normalizedEmailSchema = z
  .string()
  .trim()
  .email("Enter a valid email address.")
  .max(320, "Email must be 320 characters or fewer.")
  .transform((email) => email.toLowerCase());

const registrationInputSchema = z
  .object({
    name: fullNameSchema,
    email: normalizedEmailSchema,
    password: passwordSchema,
  })
  .strict();

export const registerCustomerSchema = registrationInputSchema.transform(
  ({ name, email, password }) => {
    const [firstName = "", ...lastNameParts] = name.split(/\s+/);
    return {
      firstName,
      lastName: lastNameParts.join(" "),
      email,
      password,
    };
  },
);

export type RegisterCustomerInput = z.output<typeof registerCustomerSchema>;
