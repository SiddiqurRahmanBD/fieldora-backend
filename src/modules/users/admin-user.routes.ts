import { Router } from "express";
import { authenticate } from "../../middleware/authenticate.js";
import { authorizeRoles } from "../../middleware/authorize.js";
import { validate } from "../../middleware/validate.js";
import {
  createAdminGetUserController,
  createAdminListUsersController,
  createAdminUpdateTechnicianRateController,
  createAdminUpdateUserStatusController,
} from "./user.controller.js";
import {
  adminTechnicianRateSchema,
  adminUsersQuerySchema,
  updateUserStatusSchema,
  userIdParamsSchema,
} from "./user.schemas.js";

export const adminUserRoutes: ReturnType<typeof Router> = Router();

const listValidation = validate({ query: adminUsersQuerySchema });
const paramsValidation = validate({ params: userIdParamsSchema });
const statusValidation = validate({ params: userIdParamsSchema, body: updateUserStatusSchema });
const technicianRateValidation = validate({
  params: userIdParamsSchema,
  body: adminTechnicianRateSchema,
});

adminUserRoutes.use(authenticate, authorizeRoles("ADMIN"));
adminUserRoutes.get("/", listValidation, createAdminListUsersController(listValidation));
adminUserRoutes.get("/:userId", paramsValidation, createAdminGetUserController(paramsValidation));
adminUserRoutes.patch(
  "/:userId/status",
  statusValidation,
  createAdminUpdateUserStatusController(statusValidation),
);
adminUserRoutes.patch(
  "/:userId/technician-profile",
  technicianRateValidation,
  createAdminUpdateTechnicianRateController(technicianRateValidation),
);
