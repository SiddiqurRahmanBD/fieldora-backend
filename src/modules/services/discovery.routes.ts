import { Router } from "express";
import { validate } from "../../middleware/validate.js";
import {
  createDiscoveryServiceGetController,
  createDiscoveryServiceListController,
} from "./service.controller.js";
import { discoveryServiceQuerySchema, serviceIdParamsSchema } from "./service.schemas.js";

export const serviceDiscoveryRoutes: ReturnType<typeof Router> = Router();

const listValidation = validate({ query: discoveryServiceQuerySchema });
const paramsValidation = validate({ params: serviceIdParamsSchema });

serviceDiscoveryRoutes.get(
  "/",
  listValidation,
  createDiscoveryServiceListController(listValidation),
);
serviceDiscoveryRoutes.get(
  "/:serviceId",
  paramsValidation,
  createDiscoveryServiceGetController(paramsValidation),
);
