import type { Request, RequestHandler } from "express";
import type { ValidationMiddleware } from "../../middleware/validate.js";
import { AppError } from "../../shared/errors/app-error.js";
import { sendCreated, sendPaginated, sendSuccess } from "../../shared/utils/api-response.js";
import type {
  adminNotificationListQuerySchema,
  createAdminNotificationSchema,
  notificationIdParamsSchema,
  notificationListQuerySchema,
} from "./notification.schemas.js";
import { notificationService } from "./notification.service.js";

type NotificationControllerService = typeof notificationService;

type IdValidation = ValidationMiddleware<{ params: typeof notificationIdParamsSchema }>;
type ListValidation = ValidationMiddleware<{ query: typeof notificationListQuerySchema }>;
type AdminListValidation = ValidationMiddleware<{ query: typeof adminNotificationListQuerySchema }>;
type AdminCreateValidation = ValidationMiddleware<{ body: typeof createAdminNotificationSchema }>;

function authenticatedUserId(request: Request): string {
  const userId = request.authenticatedUser?.id;
  if (!userId) throw new AppError("Authentication is required.", 401, "AUTHENTICATION_REQUIRED");
  return userId;
}

export function createNotificationListController(
  validation: ListValidation,
  service: NotificationControllerService = notificationService,
): RequestHandler {
  return async (request, response) => {
    const result = await service.listMine(
      authenticatedUserId(request),
      validation.getData(request).query,
    );
    sendPaginated(response, "Notifications retrieved.", result.items, result);
  };
}

export function createNotificationGetController(
  validation: IdValidation,
  service: NotificationControllerService = notificationService,
): RequestHandler {
  return async (request, response) => {
    const { notificationId } = validation.getData(request).params;
    sendSuccess(
      response,
      "Notification retrieved.",
      await service.getMine(authenticatedUserId(request), notificationId),
    );
  };
}

export function createNotificationMarkReadController(
  validation: IdValidation,
  service: NotificationControllerService = notificationService,
): RequestHandler {
  return async (request, response) => {
    const { notificationId } = validation.getData(request).params;
    sendSuccess(
      response,
      "Notification marked as read.",
      await service.markRead(authenticatedUserId(request), notificationId),
    );
  };
}

export function createNotificationMarkAllReadController(
  service: NotificationControllerService = notificationService,
): RequestHandler {
  return async (request, response) => {
    sendSuccess(
      response,
      "All notifications marked as read.",
      await service.markAllRead(authenticatedUserId(request)),
    );
  };
}

export function createNotificationDeleteController(
  validation: IdValidation,
  service: NotificationControllerService = notificationService,
): RequestHandler {
  return async (request, response) => {
    const { notificationId } = validation.getData(request).params;
    sendSuccess(
      response,
      "Notification deleted.",
      await service.deleteMine(authenticatedUserId(request), notificationId),
    );
  };
}

export function createAdminNotificationListController(
  validation: AdminListValidation,
  service: NotificationControllerService = notificationService,
): RequestHandler {
  return async (request, response) => {
    const result = await service.listAdmin(validation.getData(request).query);
    sendPaginated(response, "Notifications retrieved.", result.items, result);
  };
}

export function createAdminNotificationGetController(
  validation: IdValidation,
  service: NotificationControllerService = notificationService,
): RequestHandler {
  return async (request, response) => {
    const { notificationId } = validation.getData(request).params;
    sendSuccess(response, "Notification retrieved.", await service.getAdmin(notificationId));
  };
}

export function createAdminNotificationCreateController(
  validation: AdminCreateValidation,
  service: NotificationControllerService = notificationService,
): RequestHandler {
  return async (request, response) => {
    sendCreated(
      response,
      "Notification created.",
      await service.createAdmin(validation.getData(request).body),
    );
  };
}

export function createAdminNotificationDeleteController(
  validation: IdValidation,
  service: NotificationControllerService = notificationService,
): RequestHandler {
  return async (request, response) => {
    const { notificationId } = validation.getData(request).params;
    sendSuccess(response, "Notification deleted.", await service.deleteAdmin(notificationId));
  };
}
