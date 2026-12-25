import { Router } from "express";
import { authenticate } from "../../middleware/authenticate.js";
import { authorizeRoles } from "../../middleware/authorize.js";
import { validate } from "../../middleware/validate.js";
import {
  createAdminServiceRequestGetController,
  createAdminServiceRequestListController,
  createApproveServiceRequestController,
  createRejectServiceRequestController,
} from "./service-request.controller.js";
import {
  adminServiceRequestListQuerySchema,
  emptyRequestBodySchema,
  rejectServiceRequestSchema,
  serviceRequestIdParamsSchema,
} from "./service-request.schemas.js";

export const adminServiceRequestRoutes: ReturnType<typeof Router> = Router();

const listValidation = validate({ query: adminServiceRequestListQuerySchema });
const paramsValidation = validate({ params: serviceRequestIdParamsSchema });
const approveValidation = validate({
  params: serviceRequestIdParamsSchema,
  body: emptyRequestBodySchema,
});
const rejectValidation = validate({
  params: serviceRequestIdParamsSchema,
  body: rejectServiceRequestSchema,
});

adminServiceRequestRoutes.use(authenticate, authorizeRoles("ADMIN"));
adminServiceRequestRoutes.get(
  "/",
  listValidation,
  createAdminServiceRequestListController(listValidation),
);
adminServiceRequestRoutes.get(
  "/:requestId",
  paramsValidation,
  createAdminServiceRequestGetController(paramsValidation),
);
adminServiceRequestRoutes.patch(
  "/:requestId/approve",
  approveValidation,
  createApproveServiceRequestController(approveValidation),
);
adminServiceRequestRoutes.patch(
  "/:requestId/reject",
  rejectValidation,
  createRejectServiceRequestController(rejectValidation),
);
