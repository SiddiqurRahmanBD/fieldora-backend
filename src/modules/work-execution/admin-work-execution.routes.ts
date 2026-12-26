import { Router } from "express";
import { authenticate } from "../../middleware/authenticate.js";
import { authorizeRoles } from "../../middleware/authorize.js";
import { validate } from "../../middleware/validate.js";
import {
  createAdminAttachmentDeleteController,
  createAdminAttachmentListController,
} from "./attachment.controller.js";
import {
  createAdminReportsController,
  createAdminWorkOrderGetController,
  createAdminWorkOrderListController,
} from "./work-execution.controller.js";
import {
  adminWorkOrderExecutionQuerySchema,
  workOrderAttachmentParamsSchema,
  workOrderIdParamsSchema,
} from "./work-execution.schemas.js";

export const adminWorkExecutionRoutes: ReturnType<typeof Router> = Router();
const listValidation = validate({ query: adminWorkOrderExecutionQuerySchema });
const paramsValidation = validate({ params: workOrderIdParamsSchema });
const attachmentValidation = validate({ params: workOrderAttachmentParamsSchema });

adminWorkExecutionRoutes.use(authenticate, authorizeRoles("ADMIN"));
adminWorkExecutionRoutes.get(
  "/execution",
  listValidation,
  createAdminWorkOrderListController(listValidation),
);
adminWorkExecutionRoutes.get(
  "/:workOrderId/execution",
  paramsValidation,
  createAdminWorkOrderGetController(paramsValidation),
);
adminWorkExecutionRoutes.get(
  "/:workOrderId/reports",
  paramsValidation,
  createAdminReportsController(paramsValidation),
);
adminWorkExecutionRoutes.get(
  "/:workOrderId/attachments",
  paramsValidation,
  createAdminAttachmentListController(paramsValidation),
);
adminWorkExecutionRoutes.delete(
  "/:workOrderId/attachments/:attachmentId",
  attachmentValidation,
  createAdminAttachmentDeleteController(attachmentValidation),
);
