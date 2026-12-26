import { openApiRegistry } from "../registry.js";
import { bearerRoles, operationResponses, parameterRef, requestSchemaRef } from "./helpers.js";

const body = (schema: string) => ({
  required: true,
  content: { "application/json": { schema: requestSchemaRef(schema) } },
});

openApiRegistry.registerPath({
  method: "get",
  path: "/api/v1/technicians/me/work-orders",
  operationId: "listMyExecutionWorkOrders",
  tags: ["Work Execution"],
  summary: "List assigned work orders",
  description:
    "Lists work orders linked to the authenticated technician by an ACCEPTED or COMPLETED assignment. Pagination defaults to page 1 and pageSize 20; pageSize is capped at 100.",
  ...bearerRoles(["TECHNICIAN"]),
  parameters: [
    parameterRef("PageQueryParameter"),
    parameterRef("PageSizeQueryParameter"),
    parameterRef("WorkOrderStatusQueryParameter"),
  ],
  responses: operationResponses(
    "TechnicianExecutionWorkOrderListSuccess",
    200,
    [400, 401, 403, 404, 500],
  ),
});

openApiRegistry.registerPath({
  method: "get",
  path: "/api/v1/technicians/me/work-orders/{workOrderId}",
  operationId: "getMyExecutionWorkOrder",
  tags: ["Work Execution"],
  summary: "Get assigned work order details",
  description:
    "Returns the work order only when the authenticated technician has an ACCEPTED or COMPLETED assignment for it.",
  ...bearerRoles(["TECHNICIAN"]),
  parameters: [parameterRef("WorkOrderIdPathParameter")],
  responses: operationResponses(
    "TechnicianExecutionWorkOrderSuccess",
    200,
    [400, 401, 403, 404, 500],
  ),
});

openApiRegistry.registerPath({
  method: "get",
  path: "/api/v1/technicians/me/work-orders/{workOrderId}/reports",
  operationId: "listMyWorkOrderReports",
  tags: ["Work Execution"],
  summary: "List my reports for a work order",
  description:
    "Returns service reports created under the authenticated technician's profile for an assigned work order.",
  ...bearerRoles(["TECHNICIAN"]),
  parameters: [parameterRef("WorkOrderIdPathParameter")],
  responses: operationResponses("WorkExecutionReportsSuccess", 200, [400, 401, 403, 404, 500]),
});

openApiRegistry.registerPath({
  method: "post",
  path: "/api/v1/technicians/me/work-orders/{workOrderId}/arrival",
  operationId: "recordWorkOrderArrival",
  tags: ["Work Execution"],
  summary: "Record technician arrival",
  description:
    "Arrival can be recorded once for a SCHEDULED work order with the technician's accepted assignment and a SCHEDULED or CONFIRMED appointment. No request body is required.",
  ...bearerRoles(["TECHNICIAN"]),
  parameters: [parameterRef("WorkOrderIdPathParameter")],
  responses: operationResponses("WorkArrivalSuccess", 200, [400, 401, 403, 404, 409, 500]),
});

openApiRegistry.registerPath({
  method: "patch",
  path: "/api/v1/technicians/me/work-orders/{workOrderId}/start",
  operationId: "startWorkOrderExecution",
  tags: ["Work Execution"],
  summary: "Start work",
  description:
    "Work can start only from SCHEDULED after arrival is recorded, with the accepted assignment and a SCHEDULED or CONFIRMED appointment. The work order and appointment transition to IN_PROGRESS. No request body is required.",
  ...bearerRoles(["TECHNICIAN"]),
  parameters: [parameterRef("WorkOrderIdPathParameter")],
  responses: operationResponses("WorkStartedSuccess", 200, [400, 401, 403, 404, 409, 500]),
});

openApiRegistry.registerPath({
  method: "patch",
  path: "/api/v1/technicians/me/work-orders/{workOrderId}/progress",
  operationId: "updateWorkOrderProgress",
  tags: ["Work Execution"],
  summary: "Update work progress",
  description:
    "Progress is an integer from 0 through 99 and cannot move backwards. Updates are allowed only while the work order and its appointment are IN_PROGRESS.",
  ...bearerRoles(["TECHNICIAN"]),
  parameters: [parameterRef("WorkOrderIdPathParameter")],
  request: { body: body("WorkProgressRequest") },
  responses: operationResponses("WorkProgressUpdatedSuccess", 200, [400, 401, 403, 404, 409, 500]),
});

openApiRegistry.registerPath({
  method: "post",
  path: "/api/v1/technicians/me/work-orders/{workOrderId}/report",
  operationId: "submitWorkOrderServiceReport",
  tags: ["Work Execution"],
  summary: "Submit a service report",
  description:
    "A report can be submitted while the assigned work order and appointment are IN_PROGRESS. Multiple reports are supported.",
  ...bearerRoles(["TECHNICIAN"]),
  parameters: [parameterRef("WorkOrderIdPathParameter")],
  request: { body: body("ServiceReportRequest") },
  responses: operationResponses("WorkExecutionReportCreated", 201, [400, 401, 403, 404, 409, 500]),
});

openApiRegistry.registerPath({
  method: "patch",
  path: "/api/v1/technicians/me/work-orders/{workOrderId}/complete",
  operationId: "completeWorkOrderExecution",
  tags: ["Work Execution"],
  summary: "Complete work",
  description:
    "Only an IN_PROGRESS work order with its appointment IN_PROGRESS can be completed, and the technician must have submitted a service report. Work order, appointment, and assignment transition to COMPLETED. No request body is required.",
  ...bearerRoles(["TECHNICIAN"]),
  parameters: [parameterRef("WorkOrderIdPathParameter")],
  responses: operationResponses("WorkCompletedSuccess", 200, [400, 401, 403, 404, 409, 500]),
});

openApiRegistry.registerPath({
  method: "get",
  path: "/api/v1/admin/work-orders/execution",
  operationId: "adminListExecutionWorkOrders",
  tags: ["Work Execution"],
  summary: "List work orders for execution monitoring",
  description:
    "Filters by work order status and a case-insensitive work order number search. Results sort by createdAt, descending by default.",
  ...bearerRoles(["ADMIN"]),
  parameters: [
    parameterRef("PageQueryParameter"),
    parameterRef("PageSizeQueryParameter"),
    parameterRef("WorkOrderStatusQueryParameter"),
    parameterRef("WorkOrderSearchQueryParameter"),
    parameterRef("WorkOrderSortOrderQueryParameter"),
  ],
  responses: operationResponses("AdminExecutionWorkOrderListSuccess", 200, [400, 401, 403, 500]),
});

openApiRegistry.registerPath({
  method: "get",
  path: "/api/v1/admin/work-orders/{workOrderId}/execution",
  operationId: "adminGetExecutionWorkOrder",
  tags: ["Work Execution"],
  summary: "Get work order execution details",
  ...bearerRoles(["ADMIN"]),
  parameters: [parameterRef("WorkOrderIdPathParameter")],
  responses: operationResponses("AdminExecutionWorkOrderSuccess", 200, [400, 401, 403, 404, 500]),
});

openApiRegistry.registerPath({
  method: "get",
  path: "/api/v1/admin/work-orders/{workOrderId}/reports",
  operationId: "adminListWorkOrderReports",
  tags: ["Work Execution"],
  summary: "List service reports for review",
  description:
    "Returns all reports for the work order, including the selected technician identity fields. There is no separate report review mutation route.",
  ...bearerRoles(["ADMIN"]),
  parameters: [parameterRef("WorkOrderIdPathParameter")],
  responses: operationResponses("WorkExecutionReportsSuccess", 200, [400, 401, 403, 404, 500]),
});
