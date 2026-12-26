import { type RequestHandler, Router } from "express";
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

interface TechnicianWorkExecutionRouteOptions {
  authenticateMiddleware?: RequestHandler;
  attachmentUploadController?: RequestHandler;
}

export function createTechnicianWorkExecutionRoutes(
  options: TechnicianWorkExecutionRouteOptions = {},
): ReturnType<typeof Router> {
  const routes = Router();
  const listValidation = validate({ query: technicianWorkOrderQuerySchema });
  const paramsValidation = validate({ params: workOrderIdParamsSchema });
  const attachmentValidation = validate({ params: workOrderAttachmentParamsSchema });
  const emptyValidation = validate({
    params: workOrderIdParamsSchema,
    body: emptyWorkExecutionBodySchema,
  });
  const progressValidation = validate({
    params: workOrderIdParamsSchema,
    body: workProgressSchema,
  });
  const reportValidation = validate({ params: workOrderIdParamsSchema, body: serviceReportSchema });

  routes.use(options.authenticateMiddleware ?? authenticate, authorizeRoles("TECHNICIAN"));
  routes.get(
    "/me/work-orders",
    listValidation,
    createTechnicianWorkOrderListController(listValidation),
  );
  routes.get(
    "/me/work-orders/:workOrderId",
    paramsValidation,
    createTechnicianWorkOrderGetController(paramsValidation),
  );
  routes.get(
    "/me/work-orders/:workOrderId/reports",
    paramsValidation,
    createTechnicianReportsController(paramsValidation),
  );
  routes.post(
    "/me/work-orders/:workOrderId/attachments",
    paramsValidation,
    parseAttachmentUpload,
    validateImageSignature,
    options.attachmentUploadController ??
      createTechnicianAttachmentUploadController(paramsValidation),
  );
  routes.get(
    "/me/work-orders/:workOrderId/attachments",
    paramsValidation,
    createTechnicianAttachmentListController(paramsValidation),
  );
  routes.delete(
    "/me/work-orders/:workOrderId/attachments/:attachmentId",
    attachmentValidation,
    createTechnicianAttachmentDeleteController(attachmentValidation),
  );
  routes.post(
    "/me/work-orders/:workOrderId/arrival",
    emptyValidation,
    createArrivalController(emptyValidation),
  );
  routes.patch(
    "/me/work-orders/:workOrderId/start",
    emptyValidation,
    createStartWorkController(emptyValidation),
  );
  routes.patch(
    "/me/work-orders/:workOrderId/progress",
    progressValidation,
    createProgressController(progressValidation),
  );
  routes.post(
    "/me/work-orders/:workOrderId/report",
    reportValidation,
    createServiceReportController(reportValidation),
  );
  routes.patch(
    "/me/work-orders/:workOrderId/complete",
    emptyValidation,
    createCompleteWorkController(emptyValidation),
  );
  return routes;
}

export const technicianWorkExecutionRoutes: ReturnType<typeof Router> =
  createTechnicianWorkExecutionRoutes();
