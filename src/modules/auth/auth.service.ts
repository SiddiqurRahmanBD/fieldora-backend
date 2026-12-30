import { randomBytes } from "node:crypto";
import type { PrismaClient, UserRole } from "@prisma/client";
import { env } from "../../config/env.js";
import { getPrismaClient } from "../../lib/prisma.js";
import { AppError } from "../../shared/errors/app-error.js";
import type { DemoLoginInput } from "./demo.schema.js";
import { type GoogleTokenVerifier, verifyGoogleIdToken } from "./google-token.js";
import { generateToken, hashRefreshToken, verifyToken } from "./jwt.js";
import type { LoginInput } from "./login.schema.js";
import { hashPassword, verifyPassword } from "./password.js";
import type { RegisterCustomerInput } from "./registration.schema.js";

type AuthPrisma = Pick<PrismaClient, "user" | "refreshToken" | "$transaction">;

export interface AuthServiceDependencies {
  getPrismaClient: () => AuthPrisma;
  hashPassword: (password: string) => Promise<string>;
  verifyPassword: (passwordHash: string, password: string) => Promise<boolean>;
  verifyGoogleToken?: GoogleTokenVerifier;
  demoConfig?: {
    enabled: boolean;
    emails: Record<UserRole, string | undefined>;
  };
}

export interface DemoLoginStatus {
  enabled: boolean;
  roles: Record<UserRole, boolean>;
}

export interface RegisteredCustomer {
  id: string;
  name: string;
  email: string;
  role: "CUSTOMER";
}

export interface AuthenticatedUser {
  id: string;
  name: string;
  email: string;
  role: UserRole;
}

export interface LoginResult {
  user: AuthenticatedUser;
  accessToken: string;
  refreshToken: string;
}

export interface RefreshedSession {
  accessToken: string;
  refreshToken: string;
}

export interface GoogleLinkResult {
  user: AuthenticatedUser;
  linked: boolean;
}

async function issueSession(prisma: AuthPrisma, user: AuthenticatedUser): Promise<LoginResult> {
  const [access, refresh] = await Promise.all([
    generateToken(user.id, "access"),
    generateToken(user.id, "refresh"),
  ]);
  await prisma.refreshToken.create({
    data: {
      userId: user.id,
      tokenHash: hashRefreshToken(refresh.token),
      expiresAt: new Date(refresh.expiresAt * 1000),
    },
    select: { id: true },
  });
  return { user, accessToken: access.token, refreshToken: refresh.token };
}

function safeAuthenticatedUser(user: {
  id: string;
  email: string;
  firstName: string;
  lastName: string;
  role: UserRole;
}): AuthenticatedUser {
  return {
    id: user.id,
    email: user.email,
    name: `${user.firstName} ${user.lastName}`.trim(),
    role: user.role,
  };
}

function isPrismaUniqueConstraintError(error: unknown): boolean {
  return typeof error === "object" && error !== null && "code" in error && error.code === "P2002";
}

function duplicateEmailError(): AppError {
  return new AppError("An account with this email already exists.", 409, "EMAIL_ALREADY_EXISTS");
}

export function createAuthService(dependencies: AuthServiceDependencies) {
  return {
    async registerCustomer(input: RegisterCustomerInput): Promise<RegisteredCustomer> {
      const prisma = dependencies.getPrismaClient();
      const existingUser = await prisma.user.findFirst({
        where: { email: { equals: input.email, mode: "insensitive" } },
        select: { id: true },
      });

      if (existingUser) {
        throw duplicateEmailError();
      }

      const passwordHash = await dependencies.hashPassword(input.password);

      try {
        const user = await prisma.$transaction(async (transaction) => {
          const createdUser = await transaction.user.create({
            data: {
              email: input.email,
              passwordHash,
              firstName: input.firstName,
              lastName: input.lastName,
              role: "CUSTOMER",
            },
            select: {
              id: true,
              email: true,
              firstName: true,
              lastName: true,
            },
          });

          await transaction.customerProfile.create({
            data: { userId: createdUser.id },
            select: { id: true },
          });

          return createdUser;
        });

        return {
          id: user.id,
          name: `${user.firstName} ${user.lastName}`.trim(),
          email: user.email,
          role: "CUSTOMER",
        };
      } catch (error) {
        if (isPrismaUniqueConstraintError(error)) {
          throw duplicateEmailError();
        }
        throw error;
      }
    },
    async login(input: LoginInput): Promise<LoginResult> {
      const prisma = dependencies.getPrismaClient();
      const user = await prisma.user.findFirst({
        where: { email: { equals: input.email, mode: "insensitive" } },
        select: {
          id: true,
          email: true,
          passwordHash: true,
          firstName: true,
          lastName: true,
          role: true,
          status: true,
          deletedAt: true,
        },
      });

      if (!user || user.status !== "ACTIVE" || user.deletedAt !== null) {
        throw invalidCredentialsError();
      }

      const passwordMatches = await dependencies.verifyPassword(user.passwordHash, input.password);
      if (!passwordMatches) {
        throw invalidCredentialsError();
      }

      return issueSession(prisma, safeAuthenticatedUser(user));
    },
    async googleLogin(idToken: string): Promise<LoginResult> {
      const identity = await (dependencies.verifyGoogleToken ?? verifyGoogleIdToken)(idToken);
      const prisma = dependencies.getPrismaClient();
      const linkedUser = await prisma.user.findUnique({
        where: { googleSubject: identity.subject },
        select: {
          id: true,
          email: true,
          firstName: true,
          lastName: true,
          role: true,
          status: true,
          deletedAt: true,
        },
      });

      if (linkedUser) {
        if (linkedUser.status !== "ACTIVE" || linkedUser.deletedAt !== null) {
          throw inactiveAccountError();
        }
        if (linkedUser.role !== "CUSTOMER") {
          throw googleCustomerOnlyError();
        }
        return issueSession(prisma, safeAuthenticatedUser(linkedUser));
      }

      const email = identity.email.trim().toLowerCase();
      const existingEmail = await prisma.user.findFirst({
        where: { email: { equals: email, mode: "insensitive" } },
        select: { id: true },
      });
      if (existingEmail) {
        throw googleLinkRequiredError();
      }

      const firstName = (identity.givenName || email.split("@")[0] || "Google User").slice(0, 100);
      const lastName = identity.familyName.slice(0, 100);
      const passwordHash = await dependencies.hashPassword(randomBytes(32).toString("base64url"));
      let newUser: AuthenticatedUser;
      try {
        newUser = await prisma.$transaction(async (transaction) => {
          const createdUser = await transaction.user.create({
            data: {
              email,
              googleSubject: identity.subject,
              emailVerified: true,
              passwordHash,
              firstName,
              lastName,
              role: "CUSTOMER",
            },
            select: { id: true, email: true, firstName: true, lastName: true, role: true },
          });
          await transaction.customerProfile.create({
            data: { userId: createdUser.id },
            select: { id: true },
          });
          return safeAuthenticatedUser(createdUser);
        });
      } catch (error) {
        if (isPrismaUniqueConstraintError(error)) {
          throw new AppError(
            "This Google identity or email is already registered.",
            409,
            "GOOGLE_ACCOUNT_CONFLICT",
          );
        }
        throw error;
      }
      return issueSession(prisma, newUser);
    },
    async linkGoogleAccount(
      userId: string,
      currentPassword: string,
      idToken: string,
    ): Promise<GoogleLinkResult> {
      const identity = await (dependencies.verifyGoogleToken ?? verifyGoogleIdToken)(idToken);
      const prisma = dependencies.getPrismaClient();
      const user = await prisma.user.findUnique({
        where: { id: userId },
        select: {
          id: true,
          email: true,
          firstName: true,
          lastName: true,
          role: true,
          status: true,
          deletedAt: true,
          passwordHash: true,
          googleSubject: true,
        },
      });
      if (!user || user.status !== "ACTIVE" || user.deletedAt !== null) {
        throw inactiveAccountError();
      }

      const passwordMatches = await dependencies.verifyPassword(user.passwordHash, currentPassword);
      if (!passwordMatches) throw invalidCredentialsError();
      if (identity.email !== user.email.trim().toLowerCase()) {
        throw new AppError(
          "Verified Google email must match the current account email.",
          409,
          "GOOGLE_EMAIL_MISMATCH",
        );
      }
      if (user.googleSubject && user.googleSubject !== identity.subject) {
        throw googleIdentityConflictError();
      }

      const otherOwner = await prisma.user.findUnique({
        where: { googleSubject: identity.subject },
        select: { id: true },
      });
      if (otherOwner && otherOwner.id !== user.id) throw googleIdentityConflictError();
      if (user.googleSubject === identity.subject) {
        return { user: safeAuthenticatedUser(user), linked: true };
      }

      try {
        await prisma.$transaction(async (transaction) => {
          const update = await transaction.user.updateMany({
            where: {
              id: user.id,
              email: user.email,
              passwordHash: user.passwordHash,
              status: "ACTIVE",
              deletedAt: null,
              googleSubject: null,
            },
            data: { googleSubject: identity.subject, emailVerified: true },
          });
          if (update.count !== 1) throw googleLinkConflictError();
        });
      } catch (error) {
        if (isPrismaUniqueConstraintError(error)) throw googleIdentityConflictError();
        throw error;
      }
      return { user: safeAuthenticatedUser(user), linked: true };
    },
    async refresh(rawToken: string): Promise<RefreshedSession> {
      const claims = await verifyToken(rawToken, "refresh").catch(() => {
        throw invalidRefreshTokenError();
      });
      const prisma = dependencies.getPrismaClient();
      const tokenHash = hashRefreshToken(rawToken);
      const storedToken = await prisma.refreshToken.findUnique({
        where: { tokenHash },
        select: { id: true, userId: true, expiresAt: true, revokedAt: true },
      });
      const now = new Date();
      if (
        !storedToken ||
        storedToken.userId !== claims.subject ||
        storedToken.revokedAt ||
        storedToken.expiresAt <= now
      ) {
        throw invalidRefreshTokenError();
      }
      const activeUser = await prisma.user.findUnique({
        where: { id: claims.subject },
        select: { id: true, status: true, deletedAt: true },
      });
      if (!activeUser || activeUser.status !== "ACTIVE" || activeUser.deletedAt !== null) {
        throw invalidRefreshTokenError();
      }

      const [access, replacement] = await Promise.all([
        generateToken(claims.subject, "access"),
        generateToken(claims.subject, "refresh"),
      ]);
      await prisma.$transaction(async (transaction) => {
        const revokeResult = await transaction.refreshToken.updateMany({
          where: { id: storedToken.id, revokedAt: null, expiresAt: { gt: now } },
          data: { revokedAt: now },
        });
        if (revokeResult.count !== 1) throw invalidRefreshTokenError();
        await transaction.refreshToken.create({
          data: {
            userId: claims.subject,
            tokenHash: hashRefreshToken(replacement.token),
            expiresAt: new Date(replacement.expiresAt * 1000),
          },
          select: { id: true },
        });
      });
      return { accessToken: access.token, refreshToken: replacement.token };
    },
    async logout(rawToken: string | undefined): Promise<void> {
      if (!rawToken) return;
      await dependencies.getPrismaClient().refreshToken.updateMany({
        where: { tokenHash: hashRefreshToken(rawToken), revokedAt: null },
        data: { revokedAt: new Date() },
      });
    },
    async verifySession(rawToken: string): Promise<AuthenticatedUser> {
      const claims = await verifyToken(rawToken, "refresh").catch(() => {
        throw invalidRefreshTokenError();
      });
      const prisma = dependencies.getPrismaClient();
      const tokenHash = hashRefreshToken(rawToken);
      const storedToken = await prisma.refreshToken.findUnique({
        where: { tokenHash },
        select: { id: true, userId: true, expiresAt: true, revokedAt: true },
      });
      const now = new Date();
      if (
        !storedToken ||
        storedToken.userId !== claims.subject ||
        storedToken.revokedAt ||
        storedToken.expiresAt <= now
      ) {
        throw invalidRefreshTokenError();
      }
      const activeUser = await prisma.user.findUnique({
        where: { id: claims.subject },
        select: {
          id: true,
          email: true,
          firstName: true,
          lastName: true,
          role: true,
          status: true,
          deletedAt: true,
        },
      });
      if (!activeUser || activeUser.status !== "ACTIVE" || activeUser.deletedAt !== null) {
        throw invalidRefreshTokenError();
      }
      return safeAuthenticatedUser(activeUser);
    },
    getDemoLoginStatus(): DemoLoginStatus {
      const config = dependencies.demoConfig ?? defaultDemoConfig();
      return {
        enabled: config.enabled,
        roles: {
          ADMIN: Boolean(config.enabled && config.emails.ADMIN),
          TECHNICIAN: Boolean(config.enabled && config.emails.TECHNICIAN),
          CUSTOMER: Boolean(config.enabled && config.emails.CUSTOMER),
        },
      };
    },
    async demoLogin(input: DemoLoginInput): Promise<LoginResult> {
      const config = dependencies.demoConfig ?? defaultDemoConfig();
      if (!config.enabled) {
        throw new AppError("Demo login is disabled.", 403, "DEMO_LOGIN_DISABLED");
      }
      const configuredEmail = config.emails[input.role]?.trim().toLowerCase();
      if (!configuredEmail) {
        throw new AppError(
          `Demo account for ${input.role} is not configured.`,
          404,
          "DEMO_ACCOUNT_NOT_CONFIGURED",
        );
      }
      const prisma = dependencies.getPrismaClient();
      const user = await prisma.user.findFirst({
        where: {
          email: { equals: configuredEmail, mode: "insensitive" },
          role: input.role,
        },
        select: {
          id: true,
          email: true,
          firstName: true,
          lastName: true,
          role: true,
          status: true,
          deletedAt: true,
        },
      });
      if (!user || user.status !== "ACTIVE" || user.deletedAt !== null) {
        throw new AppError(
          `Demo account for ${input.role} is not available.`,
          404,
          "DEMO_ACCOUNT_NOT_AVAILABLE",
        );
      }
      return issueSession(prisma, safeAuthenticatedUser(user));
    },
  };
}

function defaultDemoConfig(): {
  enabled: boolean;
  emails: Record<UserRole, string | undefined>;
} {
  return {
    enabled: env.DEMO_LOGIN_ENABLED,
    emails: {
      ADMIN: env.SEED_ADMIN_EMAIL,
      TECHNICIAN: env.SEED_TECHNICIAN_EMAIL,
      CUSTOMER: env.SEED_CUSTOMER_EMAIL,
    },
  };
}

function invalidCredentialsError(): AppError {
  return new AppError("Invalid email or password.", 401, "INVALID_CREDENTIALS");
}

function invalidRefreshTokenError(): AppError {
  return new AppError("Refresh token is invalid or expired.", 401, "INVALID_REFRESH_TOKEN");
}

function inactiveAccountError(): AppError {
  return new AppError("This account cannot sign in.", 401, "ACCOUNT_INACTIVE");
}

function googleCustomerOnlyError(): AppError {
  return new AppError(
    "Google sign-in is only available for customer accounts.",
    403,
    "GOOGLE_LOGIN_CUSTOMER_ONLY",
  );
}

function googleLinkRequiredError(): AppError {
  return new AppError(
    "Sign in to the existing account and explicitly link Google.",
    409,
    "GOOGLE_LINK_REQUIRED",
  );
}

function googleIdentityConflictError(): AppError {
  return new AppError(
    "This Google identity is already linked to another account.",
    409,
    "GOOGLE_IDENTITY_CONFLICT",
  );
}

function googleLinkConflictError(): AppError {
  return new AppError(
    "The account changed while linking Google. Try again.",
    409,
    "GOOGLE_LINK_CONFLICT",
  );
}

const authService = createAuthService({
  getPrismaClient,
  hashPassword,
  verifyPassword,
});

export const registerCustomer = authService.registerCustomer;
export const login = authService.login;
export const googleLogin = authService.googleLogin;
export const linkGoogleAccount = authService.linkGoogleAccount;
export const refreshSession = authService.refresh;
export const verifySession = authService.verifySession;
export const getDemoLoginStatus = authService.getDemoLoginStatus;
export const demoLogin = authService.demoLogin;
export const logout = authService.logout;
