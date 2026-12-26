import { refreshCookieName, refreshCookiePath } from "../../modules/auth/cookie.js";

export const securitySchemes = {
  BearerAccessToken: {
    type: "http",
    scheme: "bearer",
    bearerFormat: "JWT",
    description:
      "JWT access token sent as Authorization: Bearer <access-token>. Application middleware verifies the token, loads the user and role from the database, and requires an active, non-deleted account. Route-level role checks are enforced separately by application middleware; this scheme does not enforce RBAC.",
  },
  RefreshCookie: {
    type: "apiKey",
    in: "cookie",
    name: refreshCookieName,
    description: `HttpOnly refresh-token cookie scoped to ${refreshCookiePath}. SameSite follows REFRESH_COOKIE_SAME_SITE (default lax; strict, lax, or none). Secure is enabled only when NODE_ENV is production. The refresh endpoint rotates the cookie; logout revokes the presented token when present and clears the cookie. Refresh-cookie lifetime follows JWT_REFRESH_EXPIRES_IN (default 30d).`,
  },
  StripeSignatureHeader: {
    type: "apiKey",
    in: "header",
    name: "stripe-signature",
    description:
      "Stripe-generated webhook signature. The application verifies it using the raw application/json request body; this is not Bearer authentication.",
  },
} as const;
