import "dotenv/config";
import { z } from "zod";

const optionalNonEmptyString = z.preprocess(
  (value) => (value === "" ? undefined : value),
  z.string().min(1).optional(),
);
const optionalSecret = optionalNonEmptyString;
const rateLimitHmacSecret = z.preprocess(
  (value) => (value === "" ? undefined : value),
  z
    .string()
    .refine((value) => {
      if (!/^[A-Za-z0-9_-]+$/.test(value)) return false;
      const decoded = Buffer.from(value, "base64url");
      return decoded.length >= 32 && decoded.toString("base64url") === value;
    }, "must be canonical Base64URL encoding of at least 32 decoded bytes")
    .optional(),
);
const httpUrl = z
  .string()
  .url()
  .refine((value) => ["http:", "https:"].includes(new URL(value).protocol));
const optionalHttpUrl = z.preprocess(
  (value) => (value === "" ? undefined : value),
  httpUrl.optional(),
);

const environmentSchema = z
  .object({
    NODE_ENV: z.enum(["development", "test", "production"]).default("development"),
    VERCEL: z.string().optional(),
    VERCEL_ENV: z.enum(["production", "preview", "development"]).optional(),
    OPENAPI_DOCS_ENABLED: z.enum(["true", "false"]).optional(),
    DEMO_LOGIN_ENABLED: z.enum(["true", "false"]).default("false"),
    SEED_ADMIN_EMAIL: optionalNonEmptyString,
    SEED_TECHNICIAN_EMAIL: optionalNonEmptyString,
    SEED_CUSTOMER_EMAIL: optionalNonEmptyString,
    PORT: z.coerce.number().int().min(1).max(65_535).default(3000),
    DATABASE_URL: optionalNonEmptyString,
    JWT_ACCESS_SECRET: z.preprocess(
      (value) => (value === "" ? undefined : value),
      z.string().min(32).optional(),
    ),
    JWT_REFRESH_SECRET: z.preprocess(
      (value) => (value === "" ? undefined : value),
      z.string().min(32).optional(),
    ),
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
    GOOGLE_CLIENT_ID: optionalNonEmptyString,
    REFRESH_COOKIE_SAME_SITE: z.enum(["strict", "lax", "none"]).default("lax"),
    CLIENT_URL: z.string().min(1).default("http://localhost:5173"),
    STRIPE_SECRET_KEY: optionalSecret,
    STRIPE_WEBHOOK_SECRET: optionalSecret,
    STRIPE_SUCCESS_URL: optionalHttpUrl,
    STRIPE_CANCEL_URL: optionalHttpUrl,
    CLOUDINARY_CLOUD_NAME: optionalSecret,
    CLOUDINARY_API_KEY: optionalSecret,
    CLOUDINARY_API_SECRET: optionalSecret,
    UPSTASH_REDIS_REST_URL: optionalHttpUrl,
    UPSTASH_REDIS_REST_TOKEN: optionalSecret,
    RATE_LIMIT_TRUSTED_PROXY: z.enum(["direct", "vercel"]).default("direct"),
    RATE_LIMIT_HMAC_SECRET: rateLimitHmacSecret,
  })
  .superRefine((configuration, context) => {
    const sharedRateLimitStoreRequired = requiresSharedRateLimitStore(configuration);
    if (isProductionLikeDeployment(configuration)) {
      for (const key of ["JWT_ACCESS_SECRET", "JWT_REFRESH_SECRET"] as const) {
        if (!configuration[key]) {
          context.addIssue({
            code: "custom",
            path: [key],
            message: "JWT access and refresh secrets are required in production-like deployments.",
          });
        }
      }
    }

    const upstashValues = [
      configuration.UPSTASH_REDIS_REST_URL,
      configuration.UPSTASH_REDIS_REST_TOKEN,
    ];
    if (sharedRateLimitStoreRequired || upstashValues.some((value) => value !== undefined)) {
      for (const key of ["UPSTASH_REDIS_REST_URL", "UPSTASH_REDIS_REST_TOKEN"] as const) {
        if (!configuration[key]) {
          context.addIssue({
            code: "custom",
            path: [key],
            message: "Both Upstash Redis settings are required for production rate limiting.",
          });
        }
      }
    }

    if (
      sharedRateLimitStoreRequired &&
      configuration.UPSTASH_REDIS_REST_URL &&
      new URL(configuration.UPSTASH_REDIS_REST_URL).protocol !== "https:"
    ) {
      context.addIssue({
        code: "custom",
        path: ["UPSTASH_REDIS_REST_URL"],
        message: "Production rate limiting requires an HTTPS Upstash URL.",
      });
    }

    if (sharedRateLimitStoreRequired && !configuration.RATE_LIMIT_HMAC_SECRET) {
      context.addIssue({
        code: "custom",
        path: ["RATE_LIMIT_HMAC_SECRET"],
        message: "A dedicated rate-limit HMAC secret is required in production.",
      });
    }

    if (
      configuration.RATE_LIMIT_HMAC_SECRET &&
      [
        configuration.DATABASE_URL,
        configuration.JWT_ACCESS_SECRET,
        configuration.JWT_REFRESH_SECRET,
        configuration.UPSTASH_REDIS_REST_TOKEN,
        configuration.STRIPE_SECRET_KEY,
        configuration.STRIPE_WEBHOOK_SECRET,
        configuration.CLOUDINARY_API_KEY,
        configuration.CLOUDINARY_API_SECRET,
        configuration.GOOGLE_CLIENT_ID,
      ].includes(configuration.RATE_LIMIT_HMAC_SECRET)
    ) {
      context.addIssue({
        code: "custom",
        path: ["RATE_LIMIT_HMAC_SECRET"],
        message: "The rate-limit HMAC secret must be separate from integration credentials.",
      });
    }

    if (
      configuration.RATE_LIMIT_TRUSTED_PROXY === "vercel" &&
      (configuration.VERCEL !== "1" || configuration.VERCEL_ENV === undefined)
    ) {
      context.addIssue({
        code: "custom",
        path: ["RATE_LIMIT_TRUSTED_PROXY"],
        message: "Vercel proxy mode requires VERCEL=1 and a VERCEL_ENV deployment classification.",
      });
    }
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
      !isProductionLikeDeployment(configuration)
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
  "NODE_ENV" | "VERCEL_ENV" | "OPENAPI_DOCS_ENABLED"
>;

type DeploymentEnvironment = Pick<
  ReturnType<typeof validateEnvironmentConfiguration>,
  "NODE_ENV" | "VERCEL_ENV"
>;

export function isProductionLikeDeployment(configuration: DeploymentEnvironment): boolean {
  return (
    configuration.NODE_ENV === "production" ||
    configuration.VERCEL_ENV === "production" ||
    configuration.VERCEL_ENV === "preview"
  );
}

export function isOpenApiDocsEnabled(configuration: DocumentationEnvironment): boolean {
  if (configuration.OPENAPI_DOCS_ENABLED !== undefined) {
    return configuration.OPENAPI_DOCS_ENABLED === "true";
  }
  return !isProductionLikeDeployment(configuration);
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
  DEMO_LOGIN_ENABLED: parsedEnvironment.DEMO_LOGIN_ENABLED === "true",
  CLIENT_ORIGINS: clientOrigins,
});

export function requiresSharedRateLimitStore(configuration: {
  NODE_ENV: "development" | "test" | "production";
  VERCEL?: string | undefined;
  VERCEL_ENV?: "production" | "preview" | "development" | undefined;
}): boolean {
  if (isProductionLikeDeployment(configuration)) return true;
  // A Vercel runtime with an unknown deployment class fails closed. `vercel dev`
  // explicitly reports `development` and remains usable with local memory.
  return configuration.VERCEL === "1" && configuration.VERCEL_ENV !== "development";
}

export { normalizeHttpOrigin };
