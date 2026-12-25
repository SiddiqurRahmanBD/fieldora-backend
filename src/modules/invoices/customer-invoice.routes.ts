import { Router } from "express";
import { authenticate } from "../../middleware/authenticate.js";
import { authorizeRoles } from "../../middleware/authorize.js";
import { validate } from "../../middleware/validate.js";
import {
  createCustomerInvoiceGetController,
  createCustomerInvoiceListController,
} from "./invoice.controller.js";
import { customerInvoiceListQuerySchema, invoiceIdParamsSchema } from "./invoice.schemas.js";

export const customerInvoiceRoutes: ReturnType<typeof Router> = Router();
const listValidation = validate({ query: customerInvoiceListQuerySchema });
const paramsValidation = validate({ params: invoiceIdParamsSchema });

customerInvoiceRoutes.use(authenticate, authorizeRoles("CUSTOMER"));
customerInvoiceRoutes.get(
  "/me/invoices",
  listValidation,
  createCustomerInvoiceListController(listValidation),
);
customerInvoiceRoutes.get(
  "/me/invoices/:invoiceId",
  paramsValidation,
  createCustomerInvoiceGetController(paramsValidation),
);
