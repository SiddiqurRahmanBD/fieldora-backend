import { openApiRegistry } from "../registry.js";
import { bearerRoles, operationResponses, parameterRef, requestSchemaRef } from "./helpers.js";

openApiRegistry.registerPath({
  method: "post",
  path: "/api/v1/technicians/me/work-orders/{workOrderId}/attachments",
  operationId: "uploadWorkOrderAttachment",
  tags: ["Work Execution"],
  summary: "Upload a work order image",
  description:
    "Upload one JPEG, PNG, or WEBP image no larger than 5 MiB. The multipart file field is named file; additional multipart fields are not accepted. MIME type and file signature are checked. The technician must have an ACCEPTED assignment on a SCHEDULED or IN_PROGRESS work order and an active appointment. The created attachment metadata includes a signed private deliveryUrl that expires after five minutes.",
  ...bearerRoles(["TECHNICIAN"]),
  parameters: [parameterRef("WorkOrderIdPathParameter")],
  request: {
    body: {
      required: true,
      content: {
        "multipart/form-data": {
          schema: requestSchemaRef("WorkOrderAttachmentUploadRequest"),
        },
      },
    },
  },
  responses: operationResponses(
    "TechnicianAttachmentCreated",
    201,
    [400, 401, 403, 404, 413, 500, 502, 503],
  ),
});

openApiRegistry.registerPath({
  method: "get",
  path: "/api/v1/technicians/me/work-orders/{workOrderId}/attachments",
  operationId: "listTechnicianWorkOrderAttachments",
  tags: ["Work Execution"],
  summary: "List work order attachments for a technician",
  description:
    "Requires the authenticated technician's ACCEPTED assignment on a SCHEDULED or IN_PROGRESS work order and an active appointment. Each item includes metadata and a signed private deliveryUrl valid for five minutes.",
  ...bearerRoles(["TECHNICIAN"]),
  parameters: [parameterRef("WorkOrderIdPathParameter")],
  responses: operationResponses("TechnicianAttachmentListSuccess", 200, [400, 401, 403, 404, 500]),
});

openApiRegistry.registerPath({
  method: "delete",
  path: "/api/v1/technicians/me/work-orders/{workOrderId}/attachments/{attachmentId}",
  operationId: "deleteMyWorkOrderAttachment",
  tags: ["Work Execution"],
  summary: "Delete my work order attachment",
  description:
    "The technician must have an ACCEPTED assignment and active appointment for the work order. Technicians can delete only attachments uploaded by their authenticated user. The attachment is removed from storage before its database record is deleted.",
  ...bearerRoles(["TECHNICIAN"]),
  parameters: [parameterRef("WorkOrderIdPathParameter"), parameterRef("AttachmentIdPathParameter")],
  responses: operationResponses("AttachmentDeletedSuccess", 200, [400, 401, 403, 404, 500, 502]),
});

openApiRegistry.registerPath({
  method: "get",
  path: "/api/v1/customers/me/work-orders/{workOrderId}/attachments",
  operationId: "listCustomerWorkOrderAttachments",
  tags: ["Work Execution"],
  summary: "List attachment metadata for my work order",
  description:
    "The work order must belong to the customer profile associated with the authenticated database user. The response contains attachment metadata only and does not include a private download URL or storage identifier.",
  ...bearerRoles(["CUSTOMER"]),
  parameters: [parameterRef("WorkOrderIdPathParameter")],
  responses: operationResponses(
    "WorkOrderAttachmentMetadataListSuccess",
    200,
    [400, 401, 403, 404, 500],
  ),
});

openApiRegistry.registerPath({
  method: "get",
  path: "/api/v1/admin/work-orders/{workOrderId}/attachments",
  operationId: "adminListWorkOrderAttachments",
  tags: ["Work Execution"],
  summary: "List attachment metadata for a work order",
  description:
    "Returns attachment metadata only. Private Cloudinary identifiers and signed delivery URLs are not included.",
  ...bearerRoles(["ADMIN"]),
  parameters: [parameterRef("WorkOrderIdPathParameter")],
  responses: operationResponses(
    "WorkOrderAttachmentMetadataListSuccess",
    200,
    [400, 401, 403, 404, 500],
  ),
});

openApiRegistry.registerPath({
  method: "delete",
  path: "/api/v1/admin/work-orders/{workOrderId}/attachments/{attachmentId}",
  operationId: "adminDeleteWorkOrderAttachment",
  tags: ["Work Execution"],
  summary: "Delete a work order attachment",
  description:
    "ADMIN-only operation. The attachment is removed from storage before its database record is deleted. No storage identifier is accepted from the client.",
  ...bearerRoles(["ADMIN"]),
  parameters: [parameterRef("WorkOrderIdPathParameter"), parameterRef("AttachmentIdPathParameter")],
  responses: operationResponses("AttachmentDeletedSuccess", 200, [400, 401, 403, 404, 500, 502]),
});
