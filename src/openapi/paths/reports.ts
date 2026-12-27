import { openApiRegistry } from "../registry.js";
import { bearerRoles, operationResponses, parameterRef } from "./helpers.js";

const adminOnly = bearerRoles(["ADMIN"]);
const customerOnly = bearerRoles(["CUSTOMER"]);
const technicianOnly = bearerRoles(["TECHNICIAN"]);

openApiRegistry.registerPath({
  method: "get",
  path: "/api/v1/admin/reports/overview",
  operationId: "adminGetOverviewReport",
  tags: ["Reports"],
  summary: "Get administrative dashboard overview",
  description:
    "Returns aggregated counts across customers, technicians, service requests, work orders, appointments, invoices, payments, and currency-grouped revenue from successful Stripe payments only.",
  ...adminOnly,
  parameters: [
    parameterRef("ReportStartDateQueryParameter"),
    parameterRef("ReportEndDateQueryParameter"),
  ],
  responses: operationResponses("AdminOverviewReportSuccess", 200, [400, 401, 403, 500]),
});

openApiRegistry.registerPath({
  method: "get",
  path: "/api/v1/admin/reports/revenue",
  operationId: "adminGetRevenueReport",
  tags: ["Reports"],
  summary: "Get currency-aware revenue analytics",
  description:
    "Aggregates successful Stripe payments only (excludes pending, processing, failed, cancelled, and refunded payments) by day, week, month, or year.",
  ...adminOnly,
  parameters: [
    parameterRef("ReportGroupByQueryParameter"),
    parameterRef("ReportStartDateQueryParameter"),
    parameterRef("ReportEndDateQueryParameter"),
    parameterRef("ReportCurrencyQueryParameter"),
  ],
  responses: operationResponses("RevenueReportSuccess", 200, [400, 401, 403, 500]),
});

openApiRegistry.registerPath({
  method: "get",
  path: "/api/v1/admin/reports/services",
  operationId: "adminGetServiceReport",
  tags: ["Reports"],
  summary: "Get service demand and completion analytics",
  ...adminOnly,
  parameters: [
    parameterRef("ReportStartDateQueryParameter"),
    parameterRef("ReportEndDateQueryParameter"),
    parameterRef("PageQueryParameter"),
    parameterRef("PageSizeQueryParameter"),
    parameterRef("DescendingSortOrderQueryParameter"),
  ],
  responses: operationResponses("ServiceAnalyticsReportSuccess", 200, [400, 401, 403, 500]),
});

openApiRegistry.registerPath({
  method: "get",
  path: "/api/v1/admin/reports/technicians",
  operationId: "adminGetTechnicianReport",
  tags: ["Reports"],
  summary: "Get technician workload and performance analytics",
  ...adminOnly,
  parameters: [
    parameterRef("ReportStartDateQueryParameter"),
    parameterRef("ReportEndDateQueryParameter"),
    parameterRef("PageQueryParameter"),
    parameterRef("PageSizeQueryParameter"),
    parameterRef("DescendingSortOrderQueryParameter"),
  ],
  responses: operationResponses("TechnicianAnalyticsReportSuccess", 200, [400, 401, 403, 500]),
});

openApiRegistry.registerPath({
  method: "get",
  path: "/api/v1/admin/reports/customers",
  operationId: "adminGetCustomerReport",
  tags: ["Reports"],
  summary: "Get customer registration trends and activity analytics",
  ...adminOnly,
  parameters: [
    parameterRef("ReportGroupByQueryParameter"),
    parameterRef("ReportStartDateQueryParameter"),
    parameterRef("ReportEndDateQueryParameter"),
    parameterRef("PageQueryParameter"),
    parameterRef("PageSizeQueryParameter"),
    parameterRef("DescendingSortOrderQueryParameter"),
  ],
  responses: operationResponses("CustomerAnalyticsReportSuccess", 200, [400, 401, 403, 500]),
});

openApiRegistry.registerPath({
  method: "get",
  path: "/api/v1/admin/reports/reviews",
  operationId: "adminGetReviewReport",
  tags: ["Reports"],
  summary: "Get review ratings and distribution analytics",
  ...adminOnly,
  parameters: [
    parameterRef("ReportStartDateQueryParameter"),
    parameterRef("ReportEndDateQueryParameter"),
  ],
  responses: operationResponses("ReviewAnalyticsReportSuccess", 200, [400, 401, 403, 500]),
});

openApiRegistry.registerPath({
  method: "get",
  path: "/api/v1/admin/reports/operations",
  operationId: "adminGetOperationalReport",
  tags: ["Reports"],
  summary: "Get operational work order, appointment, and request decision trends",
  ...adminOnly,
  parameters: [
    parameterRef("ReportGroupByQueryParameter"),
    parameterRef("ReportStartDateQueryParameter"),
    parameterRef("ReportEndDateQueryParameter"),
  ],
  responses: operationResponses("OperationalAnalyticsReportSuccess", 200, [400, 401, 403, 500]),
});

openApiRegistry.registerPath({
  method: "get",
  path: "/api/v1/customers/me/reports/summary",
  operationId: "customerGetReportSummary",
  tags: ["Reports"],
  summary: "Get the authenticated customer's report summary",
  description:
    "Strictly scoped to the authenticated customer profile. Returns request, work order, invoice, successful Stripe payment totals, and review summaries.",
  ...customerOnly,
  parameters: [
    parameterRef("ReportStartDateQueryParameter"),
    parameterRef("ReportEndDateQueryParameter"),
  ],
  responses: operationResponses("CustomerSummaryReportSuccess", 200, [400, 401, 403, 404, 500]),
});

openApiRegistry.registerPath({
  method: "get",
  path: "/api/v1/technicians/me/reports/summary",
  operationId: "technicianGetReportSummary",
  tags: ["Reports"],
  summary: "Get the authenticated technician's report summary",
  description:
    "Strictly scoped to the authenticated technician profile. Returns assignment, completed work order, appointment, and workload summaries.",
  ...technicianOnly,
  parameters: [
    parameterRef("ReportStartDateQueryParameter"),
    parameterRef("ReportEndDateQueryParameter"),
  ],
  responses: operationResponses("TechnicianSummaryReportSuccess", 200, [400, 401, 403, 404, 500]),
});
