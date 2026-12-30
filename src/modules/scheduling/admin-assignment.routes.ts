import { Router } from "express";
import { authenticate } from "../../middleware/authenticate.js";
import { authorizeRoles } from "../../middleware/authorize.js";
import { validate } from "../../middleware/validate.js";
import { createReassignController, createUnassignController } from "./scheduling.controller.js";
import {
  assignmentIdParamsSchema,
  reassignAssignmentSchema,
  unassignAssignmentSchema,
} from "./scheduling.schemas.js";

export const adminAssignmentRoutes: ReturnType<typeof Router> = Router();
const validation = validate({ params: assignmentIdParamsSchema, body: reassignAssignmentSchema });
const unassignValidation = validate({
  params: assignmentIdParamsSchema,
  body: unassignAssignmentSchema,
});

adminAssignmentRoutes.use(authenticate, authorizeRoles("ADMIN"));
adminAssignmentRoutes.patch(
  "/:assignmentId/reassign",
  validation,
  createReassignController(validation),
);
adminAssignmentRoutes.patch(
  "/:assignmentId/unassign",
  unassignValidation,
  createUnassignController(unassignValidation),
);
