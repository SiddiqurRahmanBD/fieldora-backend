import { Router } from "express";
import { authenticate } from "../../middleware/authenticate.js";
import { authorizeRoles } from "../../middleware/authorize.js";
import { validate } from "../../middleware/validate.js";
import {
  createTechnicianAvailabilityController,
  createTechnicianGetController,
  createTechnicianListController,
} from "./scheduling.controller.js";
import {
  technicianDiscoveryQuerySchema,
  technicianProfileIdParamsSchema,
} from "./scheduling.schemas.js";

export const adminTechnicianRoutes: ReturnType<typeof Router> = Router();
const listValidation = validate({ query: technicianDiscoveryQuerySchema });
const paramsValidation = validate({ params: technicianProfileIdParamsSchema });

adminTechnicianRoutes.use(authenticate, authorizeRoles("ADMIN"));
adminTechnicianRoutes.get("/", listValidation, createTechnicianListController(listValidation));
adminTechnicianRoutes.get(
  "/:technicianProfileId",
  paramsValidation,
  createTechnicianGetController(paramsValidation),
);
adminTechnicianRoutes.get(
  "/:technicianProfileId/availability",
  paramsValidation,
  createTechnicianAvailabilityController(paramsValidation),
);
