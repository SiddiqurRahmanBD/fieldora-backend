import { Router } from "express";
import { authenticate } from "../../middleware/authenticate.js";
import { authorizeRoles } from "../../middleware/authorize.js";
import { validate } from "../../middleware/validate.js";
import {
  createAdminInvoiceGetController,
  createAdminInvoiceListController,
  createCancelInvoiceController,
  createFinalizeInvoiceController,
  createGenerateInvoiceController,
  createUpdateDraftInvoiceController,
} from "./invoice.controller.js";
import {
  adminInvoiceListQuerySchema,
  emptyInvoiceBodySchema,
  generateInvoiceSchema,
  invoiceIdParamsSchema,
  updateDraftInvoiceSchema,
  workOrderInvoiceParamsSchema,
} from "./invoice.schemas.js";

export const adminInvoiceRoutes: ReturnType<typeof Router> = Router();
const listValidation = validate({ query: adminInvoiceListQuerySchema });
const invoiceParamsValidation = validate({ params: invoiceIdParamsSchema });
const workOrderGenerateValidation = validate({
  params: workOrderInvoiceParamsSchema,
  body: generateInvoiceSchema,
});
const updateValidation = validate({
  params: invoiceIdParamsSchema,
  body: updateDraftInvoiceSchema,
});
const emptyValidation = validate({ params: invoiceIdParamsSchema, body: emptyInvoiceBodySchema });

adminInvoiceRoutes.use(authenticate, authorizeRoles("ADMIN"));
adminInvoiceRoutes.post(
  "/work-orders/:workOrderId/invoice",
  workOrderGenerateValidation,
  createGenerateInvoiceController(workOrderGenerateValidation),
);
adminInvoiceRoutes.get(
  "/invoices",
  listValidation,
  createAdminInvoiceListController(listValidation),
);
adminInvoiceRoutes.get(
  "/invoices/:invoiceId",
  invoiceParamsValidation,
  createAdminInvoiceGetController(invoiceParamsValidation),
);
adminInvoiceRoutes.patch(
  "/invoices/:invoiceId",
  updateValidation,
  createUpdateDraftInvoiceController(updateValidation),
);
adminInvoiceRoutes.patch(
  "/invoices/:invoiceId/finalize",
  emptyValidation,
  createFinalizeInvoiceController(emptyValidation),
);
adminInvoiceRoutes.patch(
  "/invoices/:invoiceId/cancel",
  emptyValidation,
  createCancelInvoiceController(emptyValidation),
);
