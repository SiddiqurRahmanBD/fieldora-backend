import { Router } from "express";
import { authenticate } from "../../middleware/authenticate.js";
import { authorizeRoles } from "../../middleware/authorize.js";
import { validate } from "../../middleware/validate.js";
import {
  createCancelServiceRequestController,
  createMyServiceRequestGetController,
  createMyServiceRequestListController,
  createServiceRequestController,
} from "./service-request.controller.js";
import {
  createServiceRequestSchema,
  customerServiceRequestListQuerySchema,
  emptyRequestBodySchema,
  serviceRequestIdParamsSchema,
} from "./service-request.schemas.js";

export const customerServiceRequestRoutes: ReturnType<typeof Router> = Router();

const createValidation = validate({ body: createServiceRequestSchema });
const listValidation = validate({ query: customerServiceRequestListQuerySchema });
const paramsValidation = validate({ params: serviceRequestIdParamsSchema });
const cancelValidation = validate({
  params: serviceRequestIdParamsSchema,
  body: emptyRequestBodySchema,
});

customerServiceRequestRoutes.use(authenticate, authorizeRoles("CUSTOMER"));
customerServiceRequestRoutes.post(
  "/",
  createValidation,
  createServiceRequestController(createValidation),
);
customerServiceRequestRoutes.get(
  "/my",
  listValidation,
  createMyServiceRequestListController(listValidation),
);
customerServiceRequestRoutes.get(
  "/:requestId",
  paramsValidation,
  createMyServiceRequestGetController(paramsValidation),
);
customerServiceRequestRoutes.patch(
  "/:requestId/cancel",
  cancelValidation,
  createCancelServiceRequestController(cancelValidation),
);
