import { createHash, randomUUID } from "node:crypto";
import { jwtVerify, SignJWT } from "jose";
import { env } from "../../config/env.js";

export type TokenType = "access" | "refresh";
export interface VerifiedToken {
  subject: string;
  tokenId: string;
  issuedAt: number;
  expiresAt: number;
  type: TokenType;
}

function secondsFromDuration(duration: string): number {
  const match = /^(\d+)([smhd])$/.exec(duration);
  if (!match?.[1] || !match[2]) throw new Error("Invalid JWT expiration configuration.");
  const amount = Number(match[1]);
  const multiplier: Record<string, number> = { s: 1, m: 60, h: 3600, d: 86400 };
  const seconds = amount * (multiplier[match[2]] ?? 0);
  if (!Number.isSafeInteger(seconds) || seconds < 1)
    throw new Error("Invalid JWT expiration configuration.");
  return seconds;
}

function secretFor(type: TokenType): Uint8Array {
  const secret = type === "access" ? process.env.JWT_ACCESS_SECRET : process.env.JWT_REFRESH_SECRET;
  if (!secret || secret.length < 32)
    throw new Error(`JWT ${type} secret is not configured securely.`);
  return new TextEncoder().encode(secret);
}

export function getTokenLifetime(type: TokenType): number {
  return secondsFromDuration(
    type === "access" ? env.JWT_ACCESS_EXPIRES_IN : env.JWT_REFRESH_EXPIRES_IN,
  );
}

export async function generateToken(
  subject: string,
  type: TokenType,
  now = Math.floor(Date.now() / 1000),
) {
  const expiresAt = now + getTokenLifetime(type);
  const tokenId = randomUUID();
  const token = await new SignJWT({ tokenType: type })
    .setProtectedHeader({ alg: "HS256", typ: "JWT" })
    .setSubject(subject)
    .setJti(tokenId)
    .setIssuedAt(now)
    .setExpirationTime(expiresAt)
    .setIssuer(env.JWT_ISSUER)
    .setAudience(env.JWT_AUDIENCE)
    .sign(secretFor(type));
  return { token, tokenId, issuedAt: now, expiresAt };
}

export async function verifyToken(
  token: string,
  expectedType: TokenType,
  now = Math.floor(Date.now() / 1000),
): Promise<VerifiedToken> {
  const { payload } = await jwtVerify(token, secretFor(expectedType), {
    algorithms: ["HS256"],
    issuer: env.JWT_ISSUER,
    audience: env.JWT_AUDIENCE,
    currentDate: new Date(now * 1000),
  });
  if (
    payload.tokenType !== expectedType ||
    !payload.sub ||
    !payload.jti ||
    typeof payload.iat !== "number" ||
    typeof payload.exp !== "number"
  ) {
    throw new Error("Invalid JWT claims.");
  }
  return {
    subject: payload.sub,
    tokenId: payload.jti,
    issuedAt: payload.iat,
    expiresAt: payload.exp,
    type: expectedType,
  };
}

export function hashRefreshToken(token: string): string {
  return createHash("sha256").update(token).digest("hex");
}
