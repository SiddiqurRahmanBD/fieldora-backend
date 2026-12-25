import { Router } from "express";
import { authenticate } from "../../middleware/authenticate.js";
import { authorizeRoles } from "../../middleware/authorize.js";
import { validate } from "../../middleware/validate.js";
import {
  createCheckoutController,
  createCustomerPaymentGetController,
  createCustomerPaymentListController,
} from "./payment.controller.js";
import {
  checkoutParamsSchema,
  customerPaymentListQuerySchema,
  paymentIdParamsSchema,
} from "./payment.schemas.js";

export const customerPaymentRoutes: ReturnType<typeof Router> = Router();

const checkoutValidation = validate({ params: checkoutParamsSchema });
const listValidation = validate({ query: customerPaymentListQuerySchema });
const paymentValidation = validate({ params: paymentIdParamsSchema });

customerPaymentRoutes.use(authenticate, authorizeRoles("CUSTOMER"));
customerPaymentRoutes.post(
  "/me/invoices/:invoiceId/payments/checkout",
  checkoutValidation,
  createCheckoutController(checkoutValidation),
);
customerPaymentRoutes.get(
  "/me/payments",
  listValidation,
  createCustomerPaymentListController(listValidation),
);
customerPaymentRoutes.get(
  "/me/payments/:paymentId",
  paymentValidation,
  createCustomerPaymentGetController(paymentValidation),
);
