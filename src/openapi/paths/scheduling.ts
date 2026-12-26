import { openApiRegistry } from "../registry.js";
import { bearerRoles, operationResponses, parameterRef, requestSchemaRef } from "./helpers.js";

const body = (schema: string) => ({
  required: true,
  content: { "application/json": { schema: requestSchemaRef(schema) } },
});

openApiRegistry.registerPath({
  method: "get",
  path: "/api/v1/admin/technicians",
  operationId: "adminDiscoverTechnicians",
  tags: ["Scheduling"],
  summary: "List eligible technicians",
  description:
    "Returns active technician profiles. skillId filters for a matching skill; isAvailable is a query string; search matches first or last name. No location filter is supported.",
  ...bearerRoles(["ADMIN"]),
  parameters: [
    parameterRef("PageQueryParameter"),
    parameterRef("PageSizeQueryParameter"),
    parameterRef("SkillIdQueryParameter"),
    parameterRef("TechnicianAvailabilityQueryParameter"),
    parameterRef("TechnicianSearchQueryParameter"),
    parameterRef("TechnicianSortByQueryParameter"),
    parameterRef("SortOrderQueryParameter"),
  ],
  responses: operationResponses("AdminTechnicianListSuccess", 200, [400, 401, 403, 500]),
});

openApiRegistry.registerPath({
  method: "get",
  path: "/api/v1/admin/technicians/{technicianProfileId}",
  operationId: "adminGetTechnician",
  tags: ["Scheduling"],
  summary: "Get technician details",
  ...bearerRoles(["ADMIN"]),
  parameters: [parameterRef("TechnicianProfileIdPathParameter")],
  responses: operationResponses("AdminTechnicianDetailSuccess", 200, [400, 401, 403, 404, 500]),
});

openApiRegistry.registerPath({
  method: "get",
  path: "/api/v1/admin/technicians/{technicianProfileId}/availability",
  operationId: "adminGetTechnicianAvailability",
  tags: ["Scheduling"],
  summary: "Get technician availability windows",
  description:
    "Availability entries use dayOfWeek values 0 through 6, minute offsets within a day, and an IANA timezone identifier.",
  ...bearerRoles(["ADMIN"]),
  parameters: [parameterRef("TechnicianProfileIdPathParameter")],
  responses: operationResponses("TechnicianAvailabilitySuccess", 200, [400, 401, 403, 404, 500]),
});

openApiRegistry.registerPath({
  method: "post",
  path: "/api/v1/admin/work-orders/{workOrderId}/assignments",
  operationId: "adminAssignTechnician",
  tags: ["Scheduling"],
  summary: "Assign a technician to a work order",
  description:
    "Creates a PENDING assignment for a currently eligible technician. Assignment is available for APPROVED or SCHEDULED work orders, subject to service availability and assignment conflict checks.",
  ...bearerRoles(["ADMIN"]),
  parameters: [parameterRef("WorkOrderIdPathParameter")],
  request: { body: body("CreateAssignmentBody") },
  responses: operationResponses("AdminAssignmentCreated", 201, [400, 401, 403, 404, 409, 500]),
});

openApiRegistry.registerPath({
  method: "patch",
  path: "/api/v1/admin/work-orders/{workOrderId}/cancel",
  operationId: "adminCancelWorkOrder",
  tags: ["Scheduling"],
  summary: "Cancel a work order",
  description:
    "Cancellation is supported while the work order is SCHEDULED. An optional note may contain 1 to 2,000 trimmed characters.",
  ...bearerRoles(["ADMIN"]),
  parameters: [parameterRef("WorkOrderIdPathParameter")],
  request: { body: body("CancelWorkOrderBody") },
  responses: operationResponses("CancelledWorkOrderSuccess", 200, [400, 401, 403, 404, 409, 500]),
});

openApiRegistry.registerPath({
  method: "get",
  path: "/api/v1/admin/work-orders/{workOrderId}/assignments",
  operationId: "adminListWorkOrderAssignments",
  tags: ["Scheduling"],
  summary: "List assignments for a work order",
  ...bearerRoles(["ADMIN"]),
  parameters: [
    parameterRef("WorkOrderIdPathParameter"),
    parameterRef("PageQueryParameter"),
    parameterRef("PageSizeQueryParameter"),
    parameterRef("AssignmentStatusQueryParameter"),
  ],
  responses: operationResponses("AdminAssignmentListSuccess", 200, [400, 401, 403, 404, 500]),
});

openApiRegistry.registerPath({
  method: "post",
  path: "/api/v1/admin/work-orders/{workOrderId}/appointments",
  operationId: "adminScheduleAppointment",
  tags: ["Scheduling"],
  summary: "Schedule an appointment",
  description:
    "startsAt and endsAt must be UTC ISO 8601 timestamps ending in Z. End must be after start, and duration cannot exceed 24 hours. The assigned technician must have a matching accepted assignment and configured availability; conflicts return 409. Availability windows are evaluated using their configured IANA timezone.",
  ...bearerRoles(["ADMIN"]),
  parameters: [parameterRef("WorkOrderIdPathParameter")],
  request: { body: body("CreateAppointmentBody") },
  responses: operationResponses("AppointmentCreated", 201, [400, 401, 403, 404, 409, 500]),
});

openApiRegistry.registerPath({
  method: "get",
  path: "/api/v1/admin/work-orders/{workOrderId}/appointments",
  operationId: "adminListWorkOrderAppointments",
  tags: ["Scheduling"],
  summary: "List appointments for a work order",
  ...bearerRoles(["ADMIN"]),
  parameters: [
    parameterRef("WorkOrderIdPathParameter"),
    parameterRef("PageQueryParameter"),
    parameterRef("PageSizeQueryParameter"),
    parameterRef("AppointmentStatusQueryParameter"),
    parameterRef("SortOrderQueryParameter"),
  ],
  responses: operationResponses("AppointmentListSuccess", 200, [400, 401, 403, 404, 500]),
});

openApiRegistry.registerPath({
  method: "patch",
  path: "/api/v1/admin/assignments/{assignmentId}/reassign",
  operationId: "adminReassignTechnician",
  tags: ["Scheduling"],
  summary: "Reassign a work order",
  description:
    "Reassignment accepts the same technicianProfileId and optional notes fields as assignment creation. Only eligible active assignments can be reassigned; state or scheduling conflicts return 409.",
  ...bearerRoles(["ADMIN"]),
  parameters: [parameterRef("AssignmentIdPathParameter")],
  request: { body: body("CreateAssignmentBody") },
  responses: operationResponses("AdminAssignmentSuccess", 200, [400, 401, 403, 404, 409, 500]),
});

openApiRegistry.registerPath({
  method: "patch",
  path: "/api/v1/admin/appointments/{appointmentId}/reschedule",
  operationId: "adminRescheduleAppointment",
  tags: ["Scheduling"],
  summary: "Reschedule an appointment",
  description:
    "Provide UTC ISO 8601 timestamps ending in Z. End must be later than start and the duration cannot exceed 24 hours. Availability and overlap are checked again; unsupported appointment or work-order states return 409.",
  ...bearerRoles(["ADMIN"]),
  parameters: [parameterRef("AppointmentIdPathParameter")],
  request: { body: body("RescheduleAppointmentBody") },
  responses: operationResponses("AppointmentSuccess", 200, [400, 401, 403, 404, 409, 500]),
});

openApiRegistry.registerPath({
  method: "get",
  path: "/api/v1/technicians/me/assignments",
  operationId: "listMyAssignments",
  tags: ["Scheduling"],
  summary: "List my assignments",
  description: "The authenticated technician's profile determines which assignments are returned.",
  ...bearerRoles(["TECHNICIAN"]),
  parameters: [
    parameterRef("PageQueryParameter"),
    parameterRef("PageSizeQueryParameter"),
    parameterRef("AssignmentStatusQueryParameter"),
  ],
  responses: operationResponses("TechnicianAssignmentListSuccess", 200, [400, 401, 403, 404, 500]),
});

openApiRegistry.registerPath({
  method: "patch",
  path: "/api/v1/technicians/me/assignments/{assignmentId}/accept",
  operationId: "acceptMyAssignment",
  tags: ["Scheduling"],
  summary: "Accept a pending assignment",
  description:
    "Only a PENDING assignment belonging to the authenticated technician can be accepted. This operation has no request body.",
  ...bearerRoles(["TECHNICIAN"]),
  parameters: [parameterRef("AssignmentIdPathParameter")],
  responses: operationResponses("TechnicianAssignmentSuccess", 200, [400, 401, 403, 404, 409, 500]),
});

openApiRegistry.registerPath({
  method: "patch",
  path: "/api/v1/technicians/me/assignments/{assignmentId}/decline",
  operationId: "declineMyAssignment",
  tags: ["Scheduling"],
  summary: "Decline a pending assignment",
  description:
    "Only a PENDING assignment belonging to the authenticated technician can be declined. This operation has no request body.",
  ...bearerRoles(["TECHNICIAN"]),
  parameters: [parameterRef("AssignmentIdPathParameter")],
  responses: operationResponses("TechnicianAssignmentSuccess", 200, [400, 401, 403, 404, 409, 500]),
});

openApiRegistry.registerPath({
  method: "get",
  path: "/api/v1/technicians/me/appointments",
  operationId: "listMyAppointments",
  tags: ["Scheduling"],
  summary: "List my appointments",
  description: "The authenticated technician's profile determines which appointments are returned.",
  ...bearerRoles(["TECHNICIAN"]),
  parameters: [
    parameterRef("PageQueryParameter"),
    parameterRef("PageSizeQueryParameter"),
    parameterRef("AppointmentStatusQueryParameter"),
  ],
  responses: operationResponses("AppointmentListSuccess", 200, [400, 401, 403, 404, 500]),
});
