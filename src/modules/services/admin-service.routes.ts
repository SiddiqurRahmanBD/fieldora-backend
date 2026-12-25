import { Router } from "express";
import { authenticate } from "../../middleware/authenticate.js";
import { authorizeRoles } from "../../middleware/authorize.js";
import { validate } from "../../middleware/validate.js";
import {
  createAdminServiceDeleteController,
  createAdminServiceGetController,
  createAdminServiceListController,
  createAdminServiceStatusController,
  createAdminServiceUpdateController,
  createServiceController,
} from "./service.controller.js";
import {
  adminServiceListQuerySchema,
  createServiceSchema,
  serviceIdParamsSchema,
  updateServiceSchema,
  updateServiceStatusSchema,
} from "./service.schemas.js";

export const adminServiceRoutes: ReturnType<typeof Router> = Router();

const createValidation = validate({ body: createServiceSchema });
const listValidation = validate({ query: adminServiceListQuerySchema });
const paramsValidation = validate({ params: serviceIdParamsSchema });
const updateValidation = validate({ params: serviceIdParamsSchema, body: updateServiceSchema });
const statusValidation = validate({
  params: serviceIdParamsSchema,
  body: updateServiceStatusSchema,
});

adminServiceRoutes.use(authenticate, authorizeRoles("ADMIN"));
adminServiceRoutes.post("/", createValidation, createServiceController(createValidation));
adminServiceRoutes.get("/", listValidation, createAdminServiceListController(listValidation));
adminServiceRoutes.get(
  "/:serviceId",
  paramsValidation,
  createAdminServiceGetController(paramsValidation),
);
adminServiceRoutes.patch(
  "/:serviceId/status",
  statusValidation,
  createAdminServiceStatusController(statusValidation),
);
adminServiceRoutes.patch(
  "/:serviceId",
  updateValidation,
  createAdminServiceUpdateController(updateValidation),
);
adminServiceRoutes.delete(
  "/:serviceId",
  paramsValidation,
  createAdminServiceDeleteController(paramsValidation),
);
