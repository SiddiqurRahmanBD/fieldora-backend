import { Router } from "express";
import { validate } from "../../middleware/validate.js";
import { createDiscoveryCategoryListController } from "./service.controller.js";
import { discoveryCategoryQuerySchema } from "./service.schemas.js";

export const serviceCategoryDiscoveryRoutes: ReturnType<typeof Router> = Router();

const listValidation = validate({ query: discoveryCategoryQuerySchema });

serviceCategoryDiscoveryRoutes.get(
  "/",
  listValidation,
  createDiscoveryCategoryListController(listValidation),
);
