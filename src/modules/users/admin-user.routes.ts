import { type RequestHandler, Router } from "express";
import { authenticate } from "../../middleware/authenticate.js";
import { authorizeRoles } from "../../middleware/authorize.js";
import { validate } from "../../middleware/validate.js";
import {
  createAdminCreateTechnicianController,
  createAdminGetUserController,
  createAdminListUsersController,
  createAdminUpdateTechnicianRateController,
  createAdminUpdateUserStatusController,
} from "./user.controller.js";
import {
  adminTechnicianRateSchema,
  adminUsersQuerySchema,
  createTechnicianSchema,
  updateUserStatusSchema,
  userIdParamsSchema,
} from "./user.schemas.js";
import { userService } from "./user.service.js";

export function createAdminUserRoutes(
  dependencies: {
    authenticateMiddleware?: RequestHandler;
    technicianCreationService?: Pick<typeof userService, "createTechnician">;
  } = {},
): ReturnType<typeof Router> {
  const routes: ReturnType<typeof Router> = Router();
  const listValidation = validate({ query: adminUsersQuerySchema });
  const paramsValidation = validate({ params: userIdParamsSchema });
  const statusValidation = validate({ params: userIdParamsSchema, body: updateUserStatusSchema });
  const technicianRateValidation = validate({
    params: userIdParamsSchema,
    body: adminTechnicianRateSchema,
  });
  const createTechnicianValidation = validate({ body: createTechnicianSchema });

  routes.use(dependencies.authenticateMiddleware ?? authenticate, authorizeRoles("ADMIN"));
  routes.get("/", listValidation, createAdminListUsersController(listValidation));
  routes.post(
    "/technicians",
    createTechnicianValidation,
    createAdminCreateTechnicianController(
      createTechnicianValidation,
      dependencies.technicianCreationService ?? userService,
    ),
  );
  routes.get("/:userId", paramsValidation, createAdminGetUserController(paramsValidation));
  routes.patch(
    "/:userId/status",
    statusValidation,
    createAdminUpdateUserStatusController(statusValidation),
  );
  routes.patch(
    "/:userId/technician-profile",
    technicianRateValidation,
    createAdminUpdateTechnicianRateController(technicianRateValidation),
  );
  return routes;
}

export const adminUserRoutes: ReturnType<typeof Router> = createAdminUserRoutes();
