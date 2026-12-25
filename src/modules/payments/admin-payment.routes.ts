import { Router } from "express";
import { authenticate } from "../../middleware/authenticate.js";
import { authorizeRoles } from "../../middleware/authorize.js";
import { validate } from "../../middleware/validate.js";
import {
  createAdminPaymentGetController,
  createAdminPaymentListController,
} from "./payment.controller.js";
import { adminPaymentListQuerySchema, paymentIdParamsSchema } from "./payment.schemas.js";

export const adminPaymentRoutes: ReturnType<typeof Router> = Router();

const listValidation = validate({ query: adminPaymentListQuerySchema });
const paymentValidation = validate({ params: paymentIdParamsSchema });

adminPaymentRoutes.use(authenticate, authorizeRoles("ADMIN"));
adminPaymentRoutes.get(
  "/payments",
  listValidation,
  createAdminPaymentListController(listValidation),
);
adminPaymentRoutes.get(
  "/payments/:paymentId",
  paymentValidation,
  createAdminPaymentGetController(paymentValidation),
);
