import { Router } from "express";
import { authRoutes } from "../modules/auth/index.js";
import { healthRoutes } from "./health.routes.js";

export const apiV1Routes: ReturnType<typeof Router> = Router();
apiV1Routes.use("/auth", authRoutes);
apiV1Routes.use(healthRoutes);
