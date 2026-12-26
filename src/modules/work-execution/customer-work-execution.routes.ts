import { Router } from "express";
import { authenticate } from "../../middleware/authenticate.js";
import { authorizeRoles } from "../../middleware/authorize.js";
import { validate } from "../../middleware/validate.js";
import { createCustomerAttachmentListController } from "./attachment.controller.js";
import { workOrderIdParamsSchema } from "./work-execution.schemas.js";

export const customerWorkExecutionRoutes: ReturnType<typeof Router> = Router();
const paramsValidation = validate({ params: workOrderIdParamsSchema });

customerWorkExecutionRoutes.use(authenticate, authorizeRoles("CUSTOMER"));
customerWorkExecutionRoutes.get(
  "/me/work-orders/:workOrderId/attachments",
  paramsValidation,
  createCustomerAttachmentListController(paramsValidation),
);
