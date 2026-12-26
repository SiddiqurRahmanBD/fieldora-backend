import type { CookieOptions } from "express";
import { env, isProductionLikeDeployment } from "../../config/env.js";

export const refreshCookieName = "fieldora_refresh";
export const refreshCookiePath = "/api/v1/auth";

export interface RefreshCookieConfiguration {
  NODE_ENV: "development" | "test" | "production";
  VERCEL_ENV?: "development" | "preview" | "production" | undefined;
  REFRESH_COOKIE_SAME_SITE: "strict" | "lax" | "none";
  JWT_REFRESH_EXPIRES_IN: string;
}

export function refreshCookieOptions(
  configuration: RefreshCookieConfiguration = env,
): CookieOptions {
  return {
    httpOnly: true,
    secure: isProductionLikeDeployment(configuration),
    sameSite: configuration.REFRESH_COOKIE_SAME_SITE,
    path: refreshCookiePath,
    maxAge: configuration.JWT_REFRESH_EXPIRES_IN.endsWith("d")
      ? Number.parseInt(configuration.JWT_REFRESH_EXPIRES_IN, 10) * 86_400_000
      : configuration.JWT_REFRESH_EXPIRES_IN.endsWith("h")
        ? Number.parseInt(configuration.JWT_REFRESH_EXPIRES_IN, 10) * 3_600_000
        : configuration.JWT_REFRESH_EXPIRES_IN.endsWith("m")
          ? Number.parseInt(configuration.JWT_REFRESH_EXPIRES_IN, 10) * 60_000
          : Number.parseInt(configuration.JWT_REFRESH_EXPIRES_IN, 10) * 1000,
  };
}
