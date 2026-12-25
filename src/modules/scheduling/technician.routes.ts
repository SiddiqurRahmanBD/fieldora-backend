import { Router } from "express";
import { authenticate } from "../../middleware/authenticate.js";
import { authorizeRoles } from "../../middleware/authorize.js";
import { validate } from "../../middleware/validate.js";
import {
  createAssignmentResponseController,
  createMyAppointmentListController,
  createMyAssignmentListController,
} from "./scheduling.controller.js";
import {
  assignmentIdParamsSchema,
  technicianAppointmentQuerySchema,
  technicianAssignmentQuerySchema,
} from "./scheduling.schemas.js";

export const technicianSchedulingRoutes: ReturnType<typeof Router> = Router();
const assignmentListValidation = validate({ query: technicianAssignmentQuerySchema });
const appointmentListValidation = validate({ query: technicianAppointmentQuerySchema });
const acceptValidation = validate({ params: assignmentIdParamsSchema });
const declineValidation = validate({ params: assignmentIdParamsSchema });
technicianSchedulingRoutes.use(authenticate, authorizeRoles("TECHNICIAN"));
technicianSchedulingRoutes.get(
  "/me/assignments",
  assignmentListValidation,
  createMyAssignmentListController(assignmentListValidation),
);
technicianSchedulingRoutes.patch(
  "/me/assignments/:assignmentId/accept",
  acceptValidation,
  createAssignmentResponseController(acceptValidation, true),
);
technicianSchedulingRoutes.patch(
  "/me/assignments/:assignmentId/decline",
  declineValidation,
  createAssignmentResponseController(declineValidation, false),
);
technicianSchedulingRoutes.get(
  "/me/appointments",
  appointmentListValidation,
  createMyAppointmentListController(appointmentListValidation),
);
