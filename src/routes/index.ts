import { Router } from "express";
import { authRoutes } from "../modules/auth/index.js";
import { adminServiceCategoryRoutes } from "../modules/services/admin-category.routes.js";
import { adminServiceRoutes } from "../modules/services/admin-service.routes.js";
import { serviceDiscoveryRoutes } from "../modules/services/discovery.routes.js";
import { serviceCategoryDiscoveryRoutes } from "../modules/services/discovery-category.routes.js";
import { adminUserRoutes } from "../modules/users/admin-user.routes.js";
import { userRoutes } from "../modules/users/user.routes.js";
import { healthRoutes } from "./health.routes.js";

export const apiV1Routes: ReturnType<typeof Router> = Router();
apiV1Routes.use("/auth", authRoutes);
apiV1Routes.use("/users", userRoutes);
apiV1Routes.use("/admin/users", adminUserRoutes);
apiV1Routes.use("/admin/service-categories", adminServiceCategoryRoutes);
apiV1Routes.use("/admin/services", adminServiceRoutes);
apiV1Routes.use("/service-categories", serviceCategoryDiscoveryRoutes);
apiV1Routes.use("/services", serviceDiscoveryRoutes);
apiV1Routes.use(healthRoutes);
