import { Router } from "express";
import { authRoutes } from "../modules/auth/index.js";
import { adminUserRoutes } from "../modules/users/admin-user.routes.js";
import { userRoutes } from "../modules/users/user.routes.js";
import { healthRoutes } from "./health.routes.js";

export const apiV1Routes: ReturnType<typeof Router> = Router();
apiV1Routes.use("/auth", authRoutes);
apiV1Routes.use("/users", userRoutes);
apiV1Routes.use("/admin/users", adminUserRoutes);
apiV1Routes.use(healthRoutes);
