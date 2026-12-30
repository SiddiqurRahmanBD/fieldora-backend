import type { Request, RequestHandler } from "express";
import type { ValidationMiddleware } from "../../middleware/validate.js";
import { AppError } from "../../shared/errors/app-error.js";
import { sendCreated, sendPaginated, sendSuccess } from "../../shared/utils/api-response.js";
import { extractAuditContext } from "../audit/audit.service.js";
import type {
  adminAppointmentQuerySchema,
  adminAssignmentQuerySchema,
  adminGlobalAppointmentQuerySchema,
  appointmentIdParamsSchema,
  assignmentIdParamsSchema,
  cancelAppointmentSchema,
  cancelWorkOrderSchema,
  createAppointmentSchema,
  createAssignmentSchema,
  reassignAssignmentSchema,
  rescheduleAppointmentSchema,
  technicianAppointmentQuerySchema,
  technicianAssignmentQuerySchema,
  technicianAvailabilityParamsSchema,
  technicianAvailabilitySchema,
  technicianDiscoveryQuerySchema,
  technicianProfileIdParamsSchema,
  unassignAssignmentSchema,
  workOrderIdParamsSchema,
} from "./scheduling.schemas.js";
import { schedulingService } from "./scheduling.service.js";

type AssignmentParams = ValidationMiddleware<{ params: typeof assignmentIdParamsSchema }>;
type TechnicianParams = ValidationMiddleware<{ params: typeof technicianProfileIdParamsSchema }>;
type DiscoveryQuery = ValidationMiddleware<{ query: typeof technicianDiscoveryQuerySchema }>;
type AssignmentListQuery = ValidationMiddleware<{
  params: typeof workOrderIdParamsSchema;
  query: typeof adminAssignmentQuerySchema;
}>;
type AppointmentListQuery = ValidationMiddleware<{
  params: typeof workOrderIdParamsSchema;
  query: typeof adminAppointmentQuerySchema;
}>;
type MyAssignmentListQuery = ValidationMiddleware<{
  query: typeof technicianAssignmentQuerySchema;
}>;
type MyAppointmentListQuery = ValidationMiddleware<{
  query: typeof technicianAppointmentQuerySchema;
}>;
type CreateAssignmentValidation = ValidationMiddleware<{
  params: typeof workOrderIdParamsSchema;
  body: typeof createAssignmentSchema;
}>;
type CancelWorkOrderValidation = ValidationMiddleware<{
  params: typeof workOrderIdParamsSchema;
  body: typeof cancelWorkOrderSchema;
}>;
type ReassignValidation = ValidationMiddleware<{
  params: typeof assignmentIdParamsSchema;
  body: typeof reassignAssignmentSchema;
}>;
type UnassignValidation = ValidationMiddleware<{
  params: typeof assignmentIdParamsSchema;
  body: typeof unassignAssignmentSchema;
}>;
type CreateAppointmentValidation = ValidationMiddleware<{
  params: typeof workOrderIdParamsSchema;
  body: typeof createAppointmentSchema;
}>;
type RescheduleValidation = ValidationMiddleware<{
  params: typeof appointmentIdParamsSchema;
  body: typeof rescheduleAppointmentSchema;
}>;

function userId(request: Request): string {
  const id = request.authenticatedUser?.id;
  if (!id) throw new AppError("Authentication is required.", 401, "AUTHENTICATION_REQUIRED");
  return id;
}

export function createTechnicianListController(validation: DiscoveryQuery): RequestHandler {
  return async (request, response) => {
    const result = await schedulingService.listTechnicians(validation.getData(request).query);
    sendPaginated(response, "Technicians retrieved successfully.", result.items, result);
  };
}

export function createTechnicianGetController(validation: TechnicianParams): RequestHandler {
  return async (request, response) => {
    const { technicianProfileId } = validation.getData(request).params;
    sendSuccess(
      response,
      "Technician retrieved successfully.",
      await schedulingService.getTechnician(technicianProfileId),
    );
  };
}

export function createTechnicianAvailabilityController(
  validation: TechnicianParams,
): RequestHandler {
  return async (request, response) => {
    const { technicianProfileId } = validation.getData(request).params;
    sendSuccess(
      response,
      "Technician availability retrieved successfully.",
      await schedulingService.getTechnicianAvailability(technicianProfileId),
    );
  };
}

export function createTechnicianAvailabilityCreateController(
  validation: ValidationMiddleware<{
    params: typeof technicianProfileIdParamsSchema;
    body: typeof technicianAvailabilitySchema;
  }>,
  service: Pick<typeof schedulingService, "createTechnicianAvailability"> = schedulingService,
): RequestHandler {
  return async (request, response) => {
    const { params, body } = validation.getData(request);
    const created = await service.createTechnicianAvailability(params.technicianProfileId, body);
    sendCreated(response, "Technician availability created successfully.", created);
  };
}

export function createTechnicianAvailabilityUpdateController(
  validation: ValidationMiddleware<{
    params: typeof technicianAvailabilityParamsSchema;
    body: typeof technicianAvailabilitySchema;
  }>,
  service: Pick<typeof schedulingService, "updateTechnicianAvailability"> = schedulingService,
): RequestHandler {
  return async (request, response) => {
    const { params, body } = validation.getData(request);
    const updated = await service.updateTechnicianAvailability(
      params.technicianProfileId,
      params.availabilityId,
      body,
    );
    sendSuccess(response, "Technician availability updated successfully.", updated);
  };
}

export function createTechnicianAvailabilityDeleteController(
  validation: ValidationMiddleware<{
    params: typeof technicianAvailabilityParamsSchema;
  }>,
  service: Pick<typeof schedulingService, "deleteTechnicianAvailability"> = schedulingService,
): RequestHandler {
  return async (request, response) => {
    const { params } = validation.getData(request);
    const result = await service.deleteTechnicianAvailability(
      params.technicianProfileId,
      params.availabilityId,
    );
    sendSuccess(response, "Technician availability removed successfully.", result);
  };
}

export function createAssignmentController(validation: CreateAssignmentValidation): RequestHandler {
  return async (request, response) => {
    const { params, body } = validation.getData(request);
    const assignment = await schedulingService.createAssignment(
      params.workOrderId,
      userId(request),
      body,
      extractAuditContext(request),
    );
    sendCreated(response, "Technician assignment created successfully.", assignment);
  };
}

export function createCancelWorkOrderController(
  validation: CancelWorkOrderValidation,
): RequestHandler {
  return async (request, response) => {
    const { params, body } = validation.getData(request);
    sendSuccess(
      response,
      "Work order cancelled successfully.",
      await schedulingService.cancelWorkOrder(
        params.workOrderId,
        userId(request),
        body,
        extractAuditContext(request),
      ),
    );
  };
}

export function createAssignmentListController(validation: AssignmentListQuery): RequestHandler {
  return async (request, response) => {
    const result = await schedulingService.listWorkOrderAssignments(
      validation.getData(request).params.workOrderId,
      validation.getData(request).query,
    );
    sendPaginated(response, "Work order assignments retrieved successfully.", result.items, result);
  };
}

export function createReassignController(validation: ReassignValidation): RequestHandler {
  return async (request, response) => {
    const { params, body } = validation.getData(request);
    sendSuccess(
      response,
      "Technician assignment updated successfully.",
      await schedulingService.reassignAssignment(
        params.assignmentId,
        userId(request),
        body,
        extractAuditContext(request),
      ),
    );
  };
}

export function createUnassignController(validation: UnassignValidation): RequestHandler {
  return async (request, response) => {
    const { params, body } = validation.getData(request);
    sendSuccess(
      response,
      "Technician assignment removed successfully.",
      await schedulingService.unassignAssignment(
        params.assignmentId,
        userId(request),
        body,
        extractAuditContext(request),
      ),
    );
  };
}

export function createMyAssignmentListController(
  validation: MyAssignmentListQuery,
): RequestHandler {
  return async (request, response) => {
    const result = await schedulingService.listMyAssignments(
      userId(request),
      validation.getData(request).query,
    );
    sendPaginated(response, "Your assignments retrieved successfully.", result.items, result);
  };
}

export function createAssignmentResponseController(
  validation: AssignmentParams,
  accepted: boolean,
): RequestHandler {
  return async (request, response) => {
    const { assignmentId } = validation.getData(request).params;
    sendSuccess(
      response,
      accepted ? "Assignment accepted successfully." : "Assignment declined successfully.",
      await schedulingService.respondToAssignment(userId(request), assignmentId, accepted),
    );
  };
}

export function createAppointmentController(
  validation: CreateAppointmentValidation,
): RequestHandler {
  return async (request, response) => {
    const { params, body } = validation.getData(request);
    sendCreated(
      response,
      "Appointment scheduled successfully.",
      await schedulingService.createAppointment(
        params.workOrderId,
        userId(request),
        body,
        extractAuditContext(request),
      ),
    );
  };
}

export function createAppointmentListController(validation: AppointmentListQuery): RequestHandler {
  return async (request, response) => {
    const result = await schedulingService.listWorkOrderAppointments(
      validation.getData(request).params.workOrderId,
      validation.getData(request).query,
    );
    sendPaginated(
      response,
      "Work order appointments retrieved successfully.",
      result.items,
      result,
    );
  };
}

export function createRescheduleController(validation: RescheduleValidation): RequestHandler {
  return async (request, response) => {
    const { params, body } = validation.getData(request);
    sendSuccess(
      response,
      "Appointment rescheduled successfully.",
      await schedulingService.rescheduleAppointment(
        params.appointmentId,
        userId(request),
        body,
        extractAuditContext(request),
      ),
    );
  };
}

export function createMyAppointmentListController(
  validation: MyAppointmentListQuery,
): RequestHandler {
  return async (request, response) => {
    const result = await schedulingService.listMyAppointments(
      userId(request),
      validation.getData(request).query,
    );
    sendPaginated(response, "Your appointments retrieved successfully.", result.items, result);
  };
}

export function createAdminGlobalAppointmentListController(
  validation: ValidationMiddleware<{ query: typeof adminGlobalAppointmentQuerySchema }>,
): RequestHandler {
  return async (request, response) => {
    const result = await schedulingService.listAdminAppointments(validation.getData(request).query);
    const totalPages = result.totalItems === 0 ? 0 : Math.ceil(result.totalItems / result.pageSize);
    sendSuccess(response, "Appointments retrieved successfully.", {
      items: result.items,
      summary: result.summary,
      pagination: {
        page: result.page,
        pageSize: result.pageSize,
        totalItems: result.totalItems,
        totalPages,
      },
    });
  };
}

export function createEligibleAssignmentsController(): RequestHandler {
  return async (_request, response) => {
    const items = await schedulingService.listEligibleAssignmentsForAppointment();
    sendSuccess(response, "Eligible assignments retrieved successfully.", items);
  };
}

export function createCancelAppointmentController(
  validation: ValidationMiddleware<{
    params: typeof appointmentIdParamsSchema;
    body: typeof cancelAppointmentSchema;
  }>,
): RequestHandler {
  return async (request, response) => {
    const { params, body } = validation.getData(request);
    sendSuccess(
      response,
      "Appointment cancelled successfully.",
      await schedulingService.cancelAppointment(
        params.appointmentId,
        userId(request),
        body,
        extractAuditContext(request),
      ),
    );
  };
}
