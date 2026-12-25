import { Router } from "express";
import { authenticate } from "../../middleware/authenticate.js";
import { authorizeRoles } from "../../middleware/authorize.js";
import { validate } from "../../middleware/validate.js";
import {
  createAppointmentController,
  createAppointmentListController,
  createAssignmentController,
  createAssignmentListController,
  createCancelWorkOrderController,
} from "./scheduling.controller.js";
import {
  adminAppointmentQuerySchema,
  adminAssignmentQuerySchema,
  cancelWorkOrderSchema,
  createAppointmentSchema,
  createAssignmentSchema,
  workOrderIdParamsSchema,
} from "./scheduling.schemas.js";

export const adminWorkOrderSchedulingRoutes: ReturnType<typeof Router> = Router();
const assignmentCreateValidation = validate({
  params: workOrderIdParamsSchema,
  body: createAssignmentSchema,
});
const assignmentListValidation = validate({
  params: workOrderIdParamsSchema,
  query: adminAssignmentQuerySchema,
});
const appointmentCreateValidation = validate({
  params: workOrderIdParamsSchema,
  body: createAppointmentSchema,
});
const appointmentListValidation = validate({
  params: workOrderIdParamsSchema,
  query: adminAppointmentQuerySchema,
});
const cancelValidation = validate({ params: workOrderIdParamsSchema, body: cancelWorkOrderSchema });

adminWorkOrderSchedulingRoutes.use(authenticate, authorizeRoles("ADMIN"));
adminWorkOrderSchedulingRoutes.post(
  "/:workOrderId/assignments",
  assignmentCreateValidation,
  createAssignmentController(assignmentCreateValidation),
);
adminWorkOrderSchedulingRoutes.patch(
  "/:workOrderId/cancel",
  cancelValidation,
  createCancelWorkOrderController(cancelValidation),
);
adminWorkOrderSchedulingRoutes.get(
  "/:workOrderId/assignments",
  assignmentListValidation,
  createAssignmentListController(assignmentListValidation),
);
adminWorkOrderSchedulingRoutes.post(
  "/:workOrderId/appointments",
  appointmentCreateValidation,
  createAppointmentController(appointmentCreateValidation),
);
adminWorkOrderSchedulingRoutes.get(
  "/:workOrderId/appointments",
  appointmentListValidation,
  createAppointmentListController(appointmentListValidation),
);
