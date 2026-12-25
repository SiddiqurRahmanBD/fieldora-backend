import { Router } from "express";
import { authenticate } from "../../middleware/authenticate.js";
import { authorizeRoles } from "../../middleware/authorize.js";
import { validate } from "../../middleware/validate.js";
import { createReassignController } from "./scheduling.controller.js";
import { assignmentIdParamsSchema, reassignAssignmentSchema } from "./scheduling.schemas.js";

export const adminAssignmentRoutes: ReturnType<typeof Router> = Router();
const validation = validate({ params: assignmentIdParamsSchema, body: reassignAssignmentSchema });

adminAssignmentRoutes.use(authenticate, authorizeRoles("ADMIN"));
adminAssignmentRoutes.patch(
  "/:assignmentId/reassign",
  validation,
  createReassignController(validation),
);
