import { Router } from "express";
import { authenticate } from "../../middleware/authenticate.js";
import { authorizeRoles } from "../../middleware/authorize.js";
import { validate } from "../../middleware/validate.js";
import {
  createAdminGlobalAppointmentListController,
  createCancelAppointmentController,
  createEligibleAssignmentsController,
  createRescheduleController,
} from "./scheduling.controller.js";
import {
  adminGlobalAppointmentQuerySchema,
  appointmentIdParamsSchema,
  cancelAppointmentSchema,
  rescheduleAppointmentSchema,
} from "./scheduling.schemas.js";

export const adminAppointmentRoutes: ReturnType<typeof Router> = Router();
const listValidation = validate({ query: adminGlobalAppointmentQuerySchema });
const validation = validate({
  params: appointmentIdParamsSchema,
  body: rescheduleAppointmentSchema,
});
const cancelValidation = validate({
  params: appointmentIdParamsSchema,
  body: cancelAppointmentSchema,
});

adminAppointmentRoutes.use(authenticate, authorizeRoles("ADMIN"));
adminAppointmentRoutes.get(
  "/",
  listValidation,
  createAdminGlobalAppointmentListController(listValidation),
);
adminAppointmentRoutes.get("/eligible-assignments", createEligibleAssignmentsController());
adminAppointmentRoutes.patch(
  "/:appointmentId/reschedule",
  validation,
  createRescheduleController(validation),
);
adminAppointmentRoutes.patch(
  "/:appointmentId/cancel",
  cancelValidation,
  createCancelAppointmentController(cancelValidation),
);
