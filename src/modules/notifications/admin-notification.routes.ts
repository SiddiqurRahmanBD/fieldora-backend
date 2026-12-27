import { type RequestHandler, Router } from "express";
import { authenticate } from "../../middleware/authenticate.js";
import { authorizeRoles } from "../../middleware/authorize.js";
import { validate } from "../../middleware/validate.js";
import {
  createAdminNotificationCreateController,
  createAdminNotificationDeleteController,
  createAdminNotificationGetController,
  createAdminNotificationListController,
} from "./notification.controller.js";
import {
  adminNotificationListQuerySchema,
  createAdminNotificationSchema,
  notificationIdParamsSchema,
} from "./notification.schemas.js";
import { notificationService } from "./notification.service.js";

type NotificationRoutesService = typeof notificationService;

export function createAdminNotificationRoutes(
  dependencies: {
    authenticateMiddleware?: RequestHandler;
    service?: NotificationRoutesService;
  } = {},
): ReturnType<typeof Router> {
  const routes: ReturnType<typeof Router> = Router();
  const authenticated = dependencies.authenticateMiddleware ?? authenticate;
  const service = dependencies.service ?? notificationService;
  const listValidation = validate({ query: adminNotificationListQuerySchema });
  const idValidation = validate({ params: notificationIdParamsSchema });
  const createValidation = validate({ body: createAdminNotificationSchema });

  routes.use("/notifications", authenticated, authorizeRoles("ADMIN"));
  routes.get(
    "/notifications",
    listValidation,
    createAdminNotificationListController(listValidation, service),
  );
  routes.post(
    "/notifications",
    createValidation,
    createAdminNotificationCreateController(createValidation, service),
  );
  routes.get(
    "/notifications/:notificationId",
    idValidation,
    createAdminNotificationGetController(idValidation, service),
  );
  routes.delete(
    "/notifications/:notificationId",
    idValidation,
    createAdminNotificationDeleteController(idValidation, service),
  );
  return routes;
}

export const adminNotificationRoutes: ReturnType<typeof Router> = createAdminNotificationRoutes();
