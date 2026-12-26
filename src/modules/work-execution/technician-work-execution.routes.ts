import { Router } from "express";
import { authenticate } from "../../middleware/authenticate.js";
import { authorizeRoles } from "../../middleware/authorize.js";
import { validate } from "../../middleware/validate.js";
import {
  createTechnicianAttachmentDeleteController,
  createTechnicianAttachmentListController,
  createTechnicianAttachmentUploadController,
} from "./attachment.controller.js";
import { parseAttachmentUpload, validateImageSignature } from "./attachment-upload.js";
import {
  createArrivalController,
  createCompleteWorkController,
  createProgressController,
  createServiceReportController,
  createStartWorkController,
  createTechnicianReportsController,
  createTechnicianWorkOrderGetController,
  createTechnicianWorkOrderListController,
} from "./work-execution.controller.js";
import {
  emptyWorkExecutionBodySchema,
  serviceReportSchema,
  technicianWorkOrderQuerySchema,
  workOrderAttachmentParamsSchema,
  workOrderIdParamsSchema,
  workProgressSchema,
} from "./work-execution.schemas.js";

export const technicianWorkExecutionRoutes: ReturnType<typeof Router> = Router();
const listValidation = validate({ query: technicianWorkOrderQuerySchema });
const paramsValidation = validate({ params: workOrderIdParamsSchema });
const attachmentValidation = validate({ params: workOrderAttachmentParamsSchema });
const emptyValidation = validate({
  params: workOrderIdParamsSchema,
  body: emptyWorkExecutionBodySchema,
});
const progressValidation = validate({ params: workOrderIdParamsSchema, body: workProgressSchema });
const reportValidation = validate({ params: workOrderIdParamsSchema, body: serviceReportSchema });

technicianWorkExecutionRoutes.use(authenticate, authorizeRoles("TECHNICIAN"));
technicianWorkExecutionRoutes.get(
  "/me/work-orders",
  listValidation,
  createTechnicianWorkOrderListController(listValidation),
);
technicianWorkExecutionRoutes.get(
  "/me/work-orders/:workOrderId",
  paramsValidation,
  createTechnicianWorkOrderGetController(paramsValidation),
);
technicianWorkExecutionRoutes.get(
  "/me/work-orders/:workOrderId/reports",
  paramsValidation,
  createTechnicianReportsController(paramsValidation),
);
technicianWorkExecutionRoutes.post(
  "/me/work-orders/:workOrderId/attachments",
  paramsValidation,
  parseAttachmentUpload,
  validateImageSignature,
  createTechnicianAttachmentUploadController(paramsValidation),
);
technicianWorkExecutionRoutes.get(
  "/me/work-orders/:workOrderId/attachments",
  paramsValidation,
  createTechnicianAttachmentListController(paramsValidation),
);
technicianWorkExecutionRoutes.delete(
  "/me/work-orders/:workOrderId/attachments/:attachmentId",
  attachmentValidation,
  createTechnicianAttachmentDeleteController(attachmentValidation),
);
technicianWorkExecutionRoutes.post(
  "/me/work-orders/:workOrderId/arrival",
  emptyValidation,
  createArrivalController(emptyValidation),
);
technicianWorkExecutionRoutes.patch(
  "/me/work-orders/:workOrderId/start",
  emptyValidation,
  createStartWorkController(emptyValidation),
);
technicianWorkExecutionRoutes.patch(
  "/me/work-orders/:workOrderId/progress",
  progressValidation,
  createProgressController(progressValidation),
);
technicianWorkExecutionRoutes.post(
  "/me/work-orders/:workOrderId/report",
  reportValidation,
  createServiceReportController(reportValidation),
);
technicianWorkExecutionRoutes.patch(
  "/me/work-orders/:workOrderId/complete",
  emptyValidation,
  createCompleteWorkController(emptyValidation),
);
