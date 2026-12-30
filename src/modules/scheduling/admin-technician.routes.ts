import { Router } from "express";
import { authenticate } from "../../middleware/authenticate.js";
import { authorizeRoles } from "../../middleware/authorize.js";
import { validate } from "../../middleware/validate.js";
import {
  createTechnicianAvailabilityController,
  createTechnicianAvailabilityCreateController,
  createTechnicianAvailabilityDeleteController,
  createTechnicianAvailabilityUpdateController,
  createTechnicianGetController,
  createTechnicianListController,
} from "./scheduling.controller.js";
import {
  technicianAvailabilityParamsSchema,
  technicianAvailabilitySchema,
  technicianDiscoveryQuerySchema,
  technicianProfileIdParamsSchema,
} from "./scheduling.schemas.js";

export const adminTechnicianRoutes: ReturnType<typeof Router> = Router();
const listValidation = validate({ query: technicianDiscoveryQuerySchema });
const paramsValidation = validate({ params: technicianProfileIdParamsSchema });
const availabilityCreateValidation = validate({
  params: technicianProfileIdParamsSchema,
  body: technicianAvailabilitySchema,
});
const availabilityUpdateValidation = validate({
  params: technicianAvailabilityParamsSchema,
  body: technicianAvailabilitySchema,
});
const availabilityParamsValidation = validate({
  params: technicianAvailabilityParamsSchema,
});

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
adminTechnicianRoutes.post(
  "/:technicianProfileId/availability",
  availabilityCreateValidation,
  createTechnicianAvailabilityCreateController(availabilityCreateValidation),
);
adminTechnicianRoutes.patch(
  "/:technicianProfileId/availability/:availabilityId",
  availabilityUpdateValidation,
  createTechnicianAvailabilityUpdateController(availabilityUpdateValidation),
);
adminTechnicianRoutes.delete(
  "/:technicianProfileId/availability/:availabilityId",
  availabilityParamsValidation,
  createTechnicianAvailabilityDeleteController(availabilityParamsValidation),
);
