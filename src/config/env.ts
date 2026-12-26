import "dotenv/config";
import { z } from "zod";

const optionalSecret = z.string().min(1).optional();
const httpUrl = z
  .string()
  .url()
  .refine((value) => ["http:", "https:"].includes(new URL(value).protocol));

const environmentSchema = z
  .object({
    NODE_ENV: z.enum(["development", "test", "production"]).default("development"),
    OPENAPI_DOCS_ENABLED: z.enum(["true", "false"]).optional(),
    PORT: z.coerce.number().int().min(1).max(65_535).default(3000),
    DATABASE_URL: z.string().min(1).optional(),
    JWT_ACCESS_SECRET: z.string().min(32).optional(),
    JWT_REFRESH_SECRET: z.string().min(32).optional(),
    JWT_ACCESS_EXPIRES_IN: z
      .string()
      .regex(/^\d+[smhd]$/)
      .default("15m"),
    JWT_REFRESH_EXPIRES_IN: z
      .string()
      .regex(/^\d+[smhd]$/)
      .default("30d"),
    JWT_ISSUER: z.string().min(1).default("fieldora-backend"),
    JWT_AUDIENCE: z.string().min(1).default("fieldora-client"),
    GOOGLE_CLIENT_ID: z.string().min(1).optional(),
    REFRESH_COOKIE_SAME_SITE: z.enum(["strict", "lax", "none"]).default("lax"),
    CLIENT_URL: z.string().min(1).default("http://localhost:5173"),
    STRIPE_SECRET_KEY: optionalSecret,
    STRIPE_WEBHOOK_SECRET: optionalSecret,
    STRIPE_SUCCESS_URL: httpUrl.optional(),
    STRIPE_CANCEL_URL: httpUrl.optional(),
    CLOUDINARY_CLOUD_NAME: optionalSecret,
    CLOUDINARY_API_KEY: optionalSecret,
    CLOUDINARY_API_SECRET: optionalSecret,
  })
  .superRefine((configuration, context) => {
    const cloudinaryValues = [
      configuration.CLOUDINARY_CLOUD_NAME,
      configuration.CLOUDINARY_API_KEY,
      configuration.CLOUDINARY_API_SECRET,
    ];
    if (
      cloudinaryValues.some((value) => value !== undefined) &&
      cloudinaryValues.some((value) => value === undefined)
    ) {
      for (const key of [
        "CLOUDINARY_CLOUD_NAME",
        "CLOUDINARY_API_KEY",
        "CLOUDINARY_API_SECRET",
      ] as const) {
        if (!configuration[key]) {
          context.addIssue({
            code: "custom",
            path: [key],
            message: "All Cloudinary settings must be configured together.",
          });
        }
      }
    }

    if (
      configuration.JWT_ACCESS_SECRET &&
      configuration.JWT_REFRESH_SECRET &&
      configuration.JWT_ACCESS_SECRET === configuration.JWT_REFRESH_SECRET
    ) {
      context.addIssue({
        code: "custom",
        path: ["JWT_REFRESH_SECRET"],
        message: "JWT_ACCESS_SECRET and JWT_REFRESH_SECRET must be different.",
      });
    }

    if (
      configuration.REFRESH_COOKIE_SAME_SITE === "none" &&
      configuration.NODE_ENV !== "production"
    ) {
      context.addIssue({
        code: "custom",
        path: ["REFRESH_COOKIE_SAME_SITE"],
        message: "REFRESH_COOKIE_SAME_SITE=none requires production Secure cookies.",
      });
    }

    const stripeValues = [
      configuration.STRIPE_SECRET_KEY,
      configuration.STRIPE_WEBHOOK_SECRET,
      configuration.STRIPE_SUCCESS_URL,
      configuration.STRIPE_CANCEL_URL,
    ];
    if (stripeValues.some((value) => value !== undefined)) {
      if (!configuration.STRIPE_SECRET_KEY) {
        context.addIssue({
          code: "custom",
          path: ["STRIPE_SECRET_KEY"],
          message: "Stripe Test Mode requires a secret key.",
        });
      } else if (!configuration.STRIPE_SECRET_KEY.startsWith("sk_test_")) {
        context.addIssue({
          code: "custom",
          path: ["STRIPE_SECRET_KEY"],
          message: "Stripe Test Mode requires an sk_test_ secret key.",
        });
      }
      if (!configuration.STRIPE_WEBHOOK_SECRET) {
        context.addIssue({
          code: "custom",
          path: ["STRIPE_WEBHOOK_SECRET"],
          message: "Stripe Test Mode requires a webhook signing secret.",
        });
      } else if (!configuration.STRIPE_WEBHOOK_SECRET.startsWith("whsec_")) {
        context.addIssue({
          code: "custom",
          path: ["STRIPE_WEBHOOK_SECRET"],
          message: "Stripe webhook signing secret must use the whsec_ prefix.",
        });
      }
      if (!configuration.STRIPE_SUCCESS_URL) {
        context.addIssue({
          code: "custom",
          path: ["STRIPE_SUCCESS_URL"],
          message: "Stripe Test Mode requires a success URL.",
        });
      } else if (!configuration.STRIPE_SUCCESS_URL.includes("{CHECKOUT_SESSION_ID}")) {
        context.addIssue({
          code: "custom",
          path: ["STRIPE_SUCCESS_URL"],
          message: "Stripe success URL must include {CHECKOUT_SESSION_ID}.",
        });
      }
      if (!configuration.STRIPE_CANCEL_URL) {
        context.addIssue({
          code: "custom",
          path: ["STRIPE_CANCEL_URL"],
          message: "Stripe Test Mode requires a cancellation URL.",
        });
      }
    }
  });

export function validateEnvironmentConfiguration(input: NodeJS.ProcessEnv) {
  const result = environmentSchema.safeParse(input);
  if (!result.success) {
    const details = result.error.issues
      .map((issue) => `${issue.path.join(".")}: ${issue.message}`)
      .join("; ");
    throw new Error(`Invalid environment configuration: ${details}`);
  }
  return result.data;
}

type DocumentationEnvironment = Pick<
  ReturnType<typeof validateEnvironmentConfiguration>,
  "NODE_ENV" | "OPENAPI_DOCS_ENABLED"
>;

export function isOpenApiDocsEnabled(configuration: DocumentationEnvironment): boolean {
  if (configuration.OPENAPI_DOCS_ENABLED !== undefined) {
    return configuration.OPENAPI_DOCS_ENABLED === "true";
  }
  return configuration.NODE_ENV !== "production";
}

function normalizeHttpOrigin(value: string): string {
  const origin = value.trim();
  if (!/^https?:\/\/[^/?#]+$/i.test(origin)) {
    throw new Error(
      `CLIENT_URL entry must be an HTTP or HTTPS origin without a path, query, or fragment: ${origin}`,
    );
  }

  let parsedOrigin: URL;
  try {
    parsedOrigin = new URL(origin);
  } catch {
    throw new Error(`Invalid CLIENT_URL origin: ${origin}`);
  }

  if (
    (parsedOrigin.protocol !== "http:" && parsedOrigin.protocol !== "https:") ||
    !parsedOrigin.hostname ||
    parsedOrigin.username ||
    parsedOrigin.password
  ) {
    throw new Error(`Invalid CLIENT_URL origin: ${origin}`);
  }

  return parsedOrigin.origin;
}

const parsedEnvironment = validateEnvironmentConfiguration(process.env);

const configuredOrigins = parsedEnvironment.CLIENT_URL.split(",").map((origin) => origin.trim());

if (configuredOrigins.some((origin) => !origin)) {
  throw new Error("CLIENT_URL must contain only non-empty comma-separated origins.");
}

const clientOrigins = [...new Set(configuredOrigins.map(normalizeHttpOrigin))];
const openApiDocsEnabled = isOpenApiDocsEnabled(parsedEnvironment);

export const env = Object.freeze({
  ...parsedEnvironment,
  OPENAPI_DOCS_ENABLED: openApiDocsEnabled,
  CLIENT_ORIGINS: clientOrigins,
});

export { normalizeHttpOrigin };
