import { Router } from "express";
import { authenticate } from "../../middleware/authenticate.js";
import { authorizeRoles } from "../../middleware/authorize.js";
import { validate } from "../../middleware/validate.js";
import { createRescheduleController } from "./scheduling.controller.js";
import { appointmentIdParamsSchema, rescheduleAppointmentSchema } from "./scheduling.schemas.js";

export const adminAppointmentRoutes: ReturnType<typeof Router> = Router();
const validation = validate({
  params: appointmentIdParamsSchema,
  body: rescheduleAppointmentSchema,
});

adminAppointmentRoutes.use(authenticate, authorizeRoles("ADMIN"));
adminAppointmentRoutes.patch(
  "/:appointmentId/reschedule",
  validation,
  createRescheduleController(validation),
);
