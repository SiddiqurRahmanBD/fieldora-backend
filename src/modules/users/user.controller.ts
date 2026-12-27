import type { RequestHandler } from "express";
import type { ValidationMiddleware } from "../../middleware/validate.js";
import { AppError } from "../../shared/errors/app-error.js";
import { sendCreated, sendPaginated, sendSuccess } from "../../shared/utils/api-response.js";
import { extractAuditContext } from "../audit/audit.service.js";
import type {
  adminTechnicianRateSchema,
  adminUsersQuerySchema,
  changePasswordSchema,
  createTechnicianSchema,
  customerProfileUpdateSchema,
  technicianProfileUpdateSchema,
  updateUserStatusSchema,
  userIdParamsSchema,
  userProfileUpdateSchema,
} from "./user.schemas.js";
import { userService } from "./user.service.js";

type MeUpdateValidation = ValidationMiddleware<{ body: typeof userProfileUpdateSchema }>;
type CustomerUpdateValidation = ValidationMiddleware<{ body: typeof customerProfileUpdateSchema }>;
type TechnicianUpdateValidation = ValidationMiddleware<{
  body: typeof technicianProfileUpdateSchema;
}>;
type ChangePasswordValidation = ValidationMiddleware<{ body: typeof changePasswordSchema }>;
type AdminQueryValidation = ValidationMiddleware<{ query: typeof adminUsersQuerySchema }>;
type UserParamsValidation = ValidationMiddleware<{ params: typeof userIdParamsSchema }>;
type StatusValidation = ValidationMiddleware<{
  params: typeof userIdParamsSchema;
  body: typeof updateUserStatusSchema;
}>;
type AdminTechnicianRateValidation = ValidationMiddleware<{
  params: typeof userIdParamsSchema;
  body: typeof adminTechnicianRateSchema;
}>;
type CreateTechnicianValidation = ValidationMiddleware<{ body: typeof createTechnicianSchema }>;

function requireUserId(request: Parameters<RequestHandler>[0]): string {
  const userId = request.authenticatedUser?.id;
  if (!userId) throw new AppError("Authentication is required.", 401, "AUTHENTICATION_REQUIRED");
  return userId;
}

export function createGetMeController(service = userService): RequestHandler {
  return async (request, response) => {
    sendSuccess(
      response,
      "Profile retrieved successfully.",
      await service.getMe(requireUserId(request)),
    );
  };
}

export function createUpdateMeController(
  validation: MeUpdateValidation,
  service = userService,
): RequestHandler {
  return async (request, response) => {
    const { body } = validation.getData(request);
    sendSuccess(
      response,
      "Profile updated successfully.",
      await service.updateMe(requireUserId(request), body),
    );
  };
}

export function createGetCustomerProfileController(service = userService): RequestHandler {
  return async (request, response) => {
    sendSuccess(
      response,
      "Customer profile retrieved successfully.",
      await service.getCustomerProfile(requireUserId(request)),
    );
  };
}

export function createUpdateCustomerProfileController(
  validation: CustomerUpdateValidation,
  service = userService,
): RequestHandler {
  return async (request, response) => {
    const { body } = validation.getData(request);
    sendSuccess(
      response,
      "Customer profile updated successfully.",
      await service.updateCustomerProfile(requireUserId(request), body),
    );
  };
}

export function createGetTechnicianProfileController(service = userService): RequestHandler {
  return async (request, response) => {
    sendSuccess(
      response,
      "Technician profile retrieved successfully.",
      await service.getTechnicianProfile(requireUserId(request)),
    );
  };
}

export function createUpdateTechnicianProfileController(
  validation: TechnicianUpdateValidation,
  service = userService,
): RequestHandler {
  return async (request, response) => {
    const { body } = validation.getData(request);
    sendSuccess(
      response,
      "Technician profile updated successfully.",
      await service.updateTechnicianProfile(requireUserId(request), body),
    );
  };
}

export function createChangePasswordController(
  validation: ChangePasswordValidation,
  service = userService,
): RequestHandler {
  return async (request, response) => {
    const { body } = validation.getData(request);
    await service.changePassword(requireUserId(request), body);
    sendSuccess(response, "Password changed successfully.", {});
  };
}

export function createAdminListUsersController(
  validation: AdminQueryValidation,
  service = userService,
): RequestHandler {
  return async (request, response) => {
    const query = validation.getData(request).query;
    const result = await service.listUsers(query);
    sendPaginated(response, "Users retrieved successfully.", result.items, result);
  };
}

export function createAdminCreateTechnicianController(
  validation: CreateTechnicianValidation,
  service: Pick<typeof userService, "createTechnician"> = userService,
): RequestHandler {
  return async (request, response) => {
    const { body } = validation.getData(request);
    sendCreated(
      response,
      "Technician account created successfully.",
      await service.createTechnician(body, extractAuditContext(request)),
    );
  };
}

export function createAdminGetUserController(
  validation: UserParamsValidation,
  service = userService,
): RequestHandler {
  return async (request, response) => {
    const { userId } = validation.getData(request).params;
    sendSuccess(response, "User retrieved successfully.", await service.getUser(userId));
  };
}

export function createAdminUpdateUserStatusController(
  validation: StatusValidation,
  service = userService,
): RequestHandler {
  return async (request, response) => {
    const { userId } = validation.getData(request).params;
    if (userId === requireUserId(request)) {
      throw new AppError(
        "Administrators cannot change their own account status.",
        403,
        "SELF_STATUS_CHANGE_FORBIDDEN",
      );
    }
    const { status } = validation.getData(request).body;
    sendSuccess(
      response,
      "User status updated successfully.",
      await service.updateUserStatus(userId, status, extractAuditContext(request)),
    );
  };
}

export function createAdminUpdateTechnicianRateController(
  validation: AdminTechnicianRateValidation,
  service = userService,
): RequestHandler {
  return async (request, response) => {
    const { userId } = validation.getData(request).params;
    const body = validation.getData(request).body;
    sendSuccess(
      response,
      "Technician hourly rate updated successfully.",
      await service.updateTechnicianHourlyRate(userId, body, extractAuditContext(request)),
    );
  };
}
