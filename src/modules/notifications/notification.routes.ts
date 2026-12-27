import { type RequestHandler, Router } from "express";
import { authenticate } from "../../middleware/authenticate.js";
import { authorizeRoles } from "../../middleware/authorize.js";
import { validate } from "../../middleware/validate.js";
import {
  createNotificationDeleteController,
  createNotificationGetController,
  createNotificationListController,
  createNotificationMarkAllReadController,
  createNotificationMarkReadController,
} from "./notification.controller.js";
import { notificationIdParamsSchema, notificationListQuerySchema } from "./notification.schemas.js";
import { notificationService } from "./notification.service.js";

type NotificationRoutesService = typeof notificationService;

export function createNotificationRoutes(
  dependencies: {
    authenticateMiddleware?: RequestHandler;
    service?: NotificationRoutesService;
  } = {},
): ReturnType<typeof Router> {
  const routes: ReturnType<typeof Router> = Router();
  const authenticated = dependencies.authenticateMiddleware ?? authenticate;
  const service = dependencies.service ?? notificationService;
  const listValidation = validate({ query: notificationListQuerySchema });
  const idValidation = validate({ params: notificationIdParamsSchema });

  routes.use(authenticated, authorizeRoles("CUSTOMER", "TECHNICIAN", "ADMIN"));
  routes.get("/", listValidation, createNotificationListController(listValidation, service));
  routes.patch("/read-all", createNotificationMarkAllReadController(service));
  routes.get(
    "/:notificationId",
    idValidation,
    createNotificationGetController(idValidation, service),
  );
  routes.patch(
    "/:notificationId/read",
    idValidation,
    createNotificationMarkReadController(idValidation, service),
  );
  routes.delete(
    "/:notificationId",
    idValidation,
    createNotificationDeleteController(idValidation, service),
  );
  return routes;
}

export const notificationRoutes: ReturnType<typeof Router> = createNotificationRoutes();
