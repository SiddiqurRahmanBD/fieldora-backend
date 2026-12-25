import { OAuth2Client, type TokenPayload } from "google-auth-library";
import { env } from "../../config/env.js";
import { AppError } from "../../shared/errors/app-error.js";

export interface GoogleIdentity {
  subject: string;
  email: string;
  givenName: string;
  familyName: string;
}

export type GoogleTokenVerifier = (idToken: string) => Promise<GoogleIdentity>;
export type GoogleVerificationClient = Pick<OAuth2Client, "verifyIdToken">;

export function createGoogleTokenVerifier(
  clientId: string | undefined,
  client: GoogleVerificationClient = new OAuth2Client(),
): GoogleTokenVerifier {
  return async (idToken) => {
    if (!clientId) {
      throw new AppError("Google sign-in is not configured.", 503, "GOOGLE_LOGIN_UNAVAILABLE");
    }

    let payload: TokenPayload | undefined;
    try {
      const ticket = await client.verifyIdToken({ idToken, audience: clientId });
      payload = ticket.getPayload();
    } catch {
      throw invalidGoogleTokenError();
    }

    if (
      !payload ||
      typeof payload.sub !== "string" ||
      payload.sub.length === 0 ||
      typeof payload.email !== "string" ||
      payload.email.length === 0 ||
      payload.email_verified !== true
    ) {
      throw invalidGoogleTokenError();
    }

    return {
      subject: payload.sub,
      email: payload.email.trim().toLowerCase(),
      givenName: payload.given_name?.trim() ?? "",
      familyName: payload.family_name?.trim() ?? "",
    };
  };
}

function invalidGoogleTokenError(): AppError {
  return new AppError("Google ID token is invalid.", 401, "INVALID_GOOGLE_TOKEN");
}

export const verifyGoogleIdToken = createGoogleTokenVerifier(env.GOOGLE_CLIENT_ID);
