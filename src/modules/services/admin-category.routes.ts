import { Router } from "express";
import { authenticate } from "../../middleware/authenticate.js";
import { authorizeRoles } from "../../middleware/authorize.js";
import { validate } from "../../middleware/validate.js";
import {
  createAdminCategoryDeleteController,
  createAdminCategoryGetController,
  createAdminCategoryListController,
  createAdminCategoryUpdateController,
  createCategoryController,
} from "./service.controller.js";
import {
  adminCategoryListQuerySchema,
  categoryIdParamsSchema,
  createCategorySchema,
  updateCategorySchema,
} from "./service.schemas.js";

export const adminServiceCategoryRoutes: ReturnType<typeof Router> = Router();

const createValidation = validate({ body: createCategorySchema });
const listValidation = validate({ query: adminCategoryListQuerySchema });
const paramsValidation = validate({ params: categoryIdParamsSchema });
const updateValidation = validate({ params: categoryIdParamsSchema, body: updateCategorySchema });

adminServiceCategoryRoutes.use(authenticate, authorizeRoles("ADMIN"));
adminServiceCategoryRoutes.post("/", createValidation, createCategoryController(createValidation));
adminServiceCategoryRoutes.get(
  "/",
  listValidation,
  createAdminCategoryListController(listValidation),
);
adminServiceCategoryRoutes.get(
  "/:categoryId",
  paramsValidation,
  createAdminCategoryGetController(paramsValidation),
);
adminServiceCategoryRoutes.patch(
  "/:categoryId",
  updateValidation,
  createAdminCategoryUpdateController(updateValidation),
);
adminServiceCategoryRoutes.delete(
  "/:categoryId",
  paramsValidation,
  createAdminCategoryDeleteController(paramsValidation),
);
