import { openApiRegistry } from "../registry.js";
import { bearerRoles, operationResponses, parameterRef, requestSchemaRef } from "./helpers.js";

const anyUser = bearerRoles(["CUSTOMER", "TECHNICIAN", "ADMIN"]);
const adminOnly = bearerRoles(["ADMIN"]);

openApiRegistry.registerPath({
  method: "get",
  path: "/api/v1/notifications",
  operationId: "listMyNotifications",
  tags: ["Notifications"],
  summary: "List notifications for the authenticated user",
  description:
    "Returns paginated notifications belonging strictly to the authenticated user. Supports filtering by type and read state, plus sorting by createdAt or readAt.",
  ...anyUser,
  parameters: [
    parameterRef("PageQueryParameter"),
    parameterRef("PageSizeQueryParameter"),
    parameterRef("NotificationTypeQueryParameter"),
    parameterRef("NotificationReadStateQueryParameter"),
    parameterRef("NotificationSortByQueryParameter"),
    parameterRef("DescendingSortOrderQueryParameter"),
  ],
  responses: operationResponses("NotificationListSuccess", 200, [400, 401, 403, 500]),
});

openApiRegistry.registerPath({
  method: "patch",
  path: "/api/v1/notifications/read-all",
  operationId: "markAllNotificationsRead",
  tags: ["Notifications"],
  summary: "Mark all unread notifications as read",
  description: "Marks every unread notification belonging to the authenticated user as read.",
  ...anyUser,
  responses: operationResponses("MarkAllNotificationsReadSuccess", 200, [401, 403, 500]),
});

openApiRegistry.registerPath({
  method: "get",
  path: "/api/v1/notifications/{notificationId}",
  operationId: "getMyNotification",
  tags: ["Notifications"],
  summary: "Get a notification owned by the authenticated user",
  description: "Returns 404 when the notification does not exist or belongs to a different user.",
  ...anyUser,
  parameters: [parameterRef("NotificationIdPathParameter")],
  responses: operationResponses("NotificationSuccess", 200, [400, 401, 403, 404, 500]),
});

openApiRegistry.registerPath({
  method: "patch",
  path: "/api/v1/notifications/{notificationId}/read",
  operationId: "markNotificationRead",
  tags: ["Notifications"],
  summary: "Mark a notification as read",
  description:
    "Marks an owned notification as read. Idempotent: preserves the original readAt timestamp if already read.",
  ...anyUser,
  parameters: [parameterRef("NotificationIdPathParameter")],
  responses: operationResponses("NotificationSuccess", 200, [400, 401, 403, 404, 500]),
});

openApiRegistry.registerPath({
  method: "delete",
  path: "/api/v1/notifications/{notificationId}",
  operationId: "deleteMyNotification",
  tags: ["Notifications"],
  summary: "Delete a notification owned by the authenticated user",
  description: "Permanently deletes a notification belonging strictly to the authenticated user.",
  ...anyUser,
  parameters: [parameterRef("NotificationIdPathParameter")],
  responses: operationResponses("DeletedNotificationSuccess", 200, [400, 401, 403, 404, 500]),
});

openApiRegistry.registerPath({
  method: "get",
  path: "/api/v1/admin/notifications",
  operationId: "adminListNotifications",
  tags: ["Notifications"],
  summary: "List notifications across all users",
  description:
    "Administrative paginated listing supporting userId, type, read state, and date-range filters. When both startDate and endDate are provided, endDate must be on or after startDate.",
  ...adminOnly,
  parameters: [
    parameterRef("PageQueryParameter"),
    parameterRef("PageSizeQueryParameter"),
    parameterRef("NotificationUserIdQueryParameter"),
    parameterRef("NotificationTypeQueryParameter"),
    parameterRef("NotificationReadStateQueryParameter"),
    parameterRef("NotificationStartDateQueryParameter"),
    parameterRef("NotificationEndDateQueryParameter"),
    parameterRef("NotificationSortByQueryParameter"),
    parameterRef("DescendingSortOrderQueryParameter"),
  ],
  responses: operationResponses("NotificationListSuccess", 200, [400, 401, 403, 500]),
});

openApiRegistry.registerPath({
  method: "post",
  path: "/api/v1/admin/notifications",
  operationId: "adminCreateNotification",
  tags: ["Notifications"],
  summary: "Create a notification for a user",
  description:
    "Creates an in-app notification for an existing non-deleted user. Optional eventKey enforces duplicate prevention per recipient and type.",
  ...adminOnly,
  request: {
    body: {
      required: true,
      content: {
        "application/json": { schema: requestSchemaRef("CreateAdminNotificationRequest") },
      },
    },
  },
  responses: operationResponses("NotificationCreated", 201, [400, 401, 403, 404, 409, 500]),
});

openApiRegistry.registerPath({
  method: "get",
  path: "/api/v1/admin/notifications/{notificationId}",
  operationId: "adminGetNotification",
  tags: ["Notifications"],
  summary: "Get any notification by ID",
  ...adminOnly,
  parameters: [parameterRef("NotificationIdPathParameter")],
  responses: operationResponses("NotificationSuccess", 200, [400, 401, 403, 404, 500]),
});

openApiRegistry.registerPath({
  method: "delete",
  path: "/api/v1/admin/notifications/{notificationId}",
  operationId: "adminDeleteNotification",
  tags: ["Notifications"],
  summary: "Delete any notification by ID",
  ...adminOnly,
  parameters: [parameterRef("NotificationIdPathParameter")],
  responses: operationResponses("DeletedNotificationSuccess", 200, [400, 401, 403, 404, 500]),
});
