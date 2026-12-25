import "express-serve-static-core";

declare global {
  namespace Express {
    interface Request {
      requestId: string;
      authenticatedUser?: {
        id: string;
        email: string;
        firstName: string;
        lastName: string;
        role: import("@prisma/client").UserRole;
      };
    }
  }
}
