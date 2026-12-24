import { Router } from "express";
import { healthRoutes } from "./health.routes.js";

export const apiV1Routes: ReturnType<typeof Router> = Router();
apiV1Routes.use(healthRoutes);
