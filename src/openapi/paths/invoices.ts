import { openApiRegistry } from "../registry.js";
import { bearerRoles, operationResponses, parameterRef, requestSchemaRef } from "./helpers.js";

const body = (schema: string) => ({
  required: true,
  content: { "application/json": { schema: requestSchemaRef(schema) } },
});

openApiRegistry.registerPath({
  method: "post",
  path: "/api/v1/admin/work-orders/{workOrderId}/invoice",
  operationId: "adminGenerateWorkOrderInvoice",
  tags: ["Invoices"],
  summary: "Generate a draft invoice for a work order",
  description:
    'Only a completed, non-cancelled work order without an existing invoice can be invoiced. The work order service line is included automatically; additionalLines, tax, and discountAmount use decimal strings. tax and discountAmount default to "0.00", and additionalLines defaults to an empty array.',
  ...bearerRoles(["ADMIN"]),
  parameters: [parameterRef("WorkOrderIdPathParameter")],
  request: { body: body("GenerateInvoiceRequest") },
  responses: operationResponses("InvoiceCreated", 201, [400, 401, 403, 404, 409, 500]),
});

openApiRegistry.registerPath({
  method: "get",
  path: "/api/v1/admin/invoices",
  operationId: "adminListInvoices",
  tags: ["Invoices"],
  summary: "List invoices",
  description:
    "Pagination defaults to page 1 and pageSize 20; pageSize is capped at 100. Results sort by createdAt descending by default.",
  ...bearerRoles(["ADMIN"]),
  parameters: [
    parameterRef("PageQueryParameter"),
    parameterRef("PageSizeQueryParameter"),
    parameterRef("InvoiceStatusQueryParameter"),
    parameterRef("CustomerProfileIdQueryParameter"),
    parameterRef("InvoiceSearchQueryParameter"),
    parameterRef("AdminInvoiceSortByQueryParameter"),
    parameterRef("DescendingSortOrderQueryParameter"),
  ],
  responses: operationResponses("InvoiceListSuccess", 200, [400, 401, 403, 500]),
});

openApiRegistry.registerPath({
  method: "get",
  path: "/api/v1/admin/invoices/{invoiceId}",
  operationId: "adminGetInvoice",
  tags: ["Invoices"],
  summary: "Get an invoice",
  ...bearerRoles(["ADMIN"]),
  parameters: [parameterRef("InvoiceIdPathParameter")],
  responses: operationResponses("InvoiceSuccess", 200, [400, 401, 403, 404, 500]),
});

openApiRegistry.registerPath({
  method: "patch",
  path: "/api/v1/admin/invoices/{invoiceId}",
  operationId: "adminUpdateDraftInvoice",
  tags: ["Invoices"],
  summary: "Update a draft invoice",
  description:
    "Only DRAFT invoices may be changed. Provide at least one field. lines replaces all invoice lines; dueAt can be set to null. The update request defaults no omitted fields.",
  ...bearerRoles(["ADMIN"]),
  parameters: [parameterRef("InvoiceIdPathParameter")],
  request: { body: body("UpdateDraftInvoiceRequest") },
  responses: operationResponses("InvoiceSuccess", 200, [400, 401, 403, 404, 409, 500]),
});

openApiRegistry.registerPath({
  method: "patch",
  path: "/api/v1/admin/invoices/{invoiceId}/finalize",
  operationId: "adminFinalizeInvoice",
  tags: ["Invoices"],
  summary: "Finalize an invoice",
  description:
    "Transitions a DRAFT invoice to UNPAID and sets issuedAt. No request body is required.",
  ...bearerRoles(["ADMIN"]),
  parameters: [parameterRef("InvoiceIdPathParameter")],
  responses: operationResponses("InvoiceSuccess", 200, [400, 401, 403, 404, 409, 500]),
});

openApiRegistry.registerPath({
  method: "patch",
  path: "/api/v1/admin/invoices/{invoiceId}/cancel",
  operationId: "adminCancelInvoice",
  tags: ["Invoices"],
  summary: "Cancel an invoice",
  description:
    "An invoice can be cancelled from DRAFT, UNPAID, or OVERDUE only when no amount has been paid and it has no active or successful payment history. No request body is required.",
  ...bearerRoles(["ADMIN"]),
  parameters: [parameterRef("InvoiceIdPathParameter")],
  responses: operationResponses("InvoiceSuccess", 200, [400, 401, 403, 404, 409, 500]),
});

openApiRegistry.registerPath({
  method: "get",
  path: "/api/v1/customers/me/invoices",
  operationId: "listMyInvoices",
  tags: ["Invoices"],
  summary: "List my invoices",
  description:
    "Results are scoped to the customer profile associated with the authenticated user. Pagination defaults to page 1 and pageSize 20, capped at 100; sort defaults to createdAt descending.",
  ...bearerRoles(["CUSTOMER"]),
  parameters: [
    parameterRef("PageQueryParameter"),
    parameterRef("PageSizeQueryParameter"),
    parameterRef("InvoiceStatusQueryParameter"),
    parameterRef("CustomerInvoiceSortByQueryParameter"),
    parameterRef("DescendingSortOrderQueryParameter"),
  ],
  responses: operationResponses("InvoiceListSuccess", 200, [400, 401, 403, 404, 500]),
});

openApiRegistry.registerPath({
  method: "get",
  path: "/api/v1/customers/me/invoices/{invoiceId}",
  operationId: "getMyInvoice",
  tags: ["Invoices"],
  summary: "Get one of my invoices",
  description:
    "The invoice is returned only when its customerProfileId matches the profile associated with the authenticated user.",
  ...bearerRoles(["CUSTOMER"]),
  parameters: [parameterRef("InvoiceIdPathParameter")],
  responses: operationResponses("InvoiceSuccess", 200, [400, 401, 403, 404, 500]),
});
