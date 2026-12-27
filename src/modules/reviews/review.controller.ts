import type { Request, RequestHandler } from "express";
import type { ValidationMiddleware } from "../../middleware/validate.js";
import { AppError } from "../../shared/errors/app-error.js";
import { sendCreated, sendPaginated, sendSuccess } from "../../shared/utils/api-response.js";
import { extractAuditContext } from "../audit/audit.service.js";
import type {
  adminReviewListQuerySchema,
  createReviewSchema,
  customerReviewListQuerySchema,
  moderateReviewSchema,
  reviewIdParamsSchema,
  workOrderReviewParamsSchema,
} from "./review.schemas.js";
import { reviewService } from "./review.service.js";

type ReviewControllerService = typeof reviewService;

type CreateValidation = ValidationMiddleware<{
  params: typeof workOrderReviewParamsSchema;
  body: typeof createReviewSchema;
}>;
type ReviewIdValidation = ValidationMiddleware<{ params: typeof reviewIdParamsSchema }>;
type ModerateValidation = ValidationMiddleware<{
  params: typeof reviewIdParamsSchema;
  body: typeof moderateReviewSchema;
}>;
type CustomerListValidation = ValidationMiddleware<{
  query: typeof customerReviewListQuerySchema;
}>;
type AdminListValidation = ValidationMiddleware<{ query: typeof adminReviewListQuerySchema }>;

function authenticatedUserId(request: Request): string {
  const userId = request.authenticatedUser?.id;
  if (!userId) throw new AppError("Authentication is required.", 401, "AUTHENTICATION_REQUIRED");
  return userId;
}

export function createCustomerReviewController(
  validation: CreateValidation,
  service: ReviewControllerService = reviewService,
): RequestHandler {
  return async (request, response) => {
    const { params, body } = validation.getData(request);
    sendCreated(
      response,
      "Review submitted.",
      await service.create(
        authenticatedUserId(request),
        params.workOrderId,
        body,
        extractAuditContext(request),
      ),
    );
  };
}

export function createCustomerReviewListController(
  validation: CustomerListValidation,
  service: ReviewControllerService = reviewService,
): RequestHandler {
  return async (request, response) => {
    const result = await service.listMine(
      authenticatedUserId(request),
      validation.getData(request).query,
    );
    sendPaginated(response, "Your reviews were retrieved.", result.items, result);
  };
}

export function createCustomerReviewGetController(
  validation: ReviewIdValidation,
  service: ReviewControllerService = reviewService,
): RequestHandler {
  return async (request, response) => {
    const { reviewId } = validation.getData(request).params;
    sendSuccess(
      response,
      "Review retrieved.",
      await service.getMine(authenticatedUserId(request), reviewId),
    );
  };
}

export function createAdminReviewListController(
  validation: AdminListValidation,
  service: ReviewControllerService = reviewService,
): RequestHandler {
  return async (request, response) => {
    const result = await service.listAdmin(validation.getData(request).query);
    sendPaginated(response, "Reviews retrieved.", result.items, result);
  };
}

export function createAdminReviewGetController(
  validation: ReviewIdValidation,
  service: ReviewControllerService = reviewService,
): RequestHandler {
  return async (request, response) => {
    const { reviewId } = validation.getData(request).params;
    sendSuccess(response, "Review retrieved.", await service.getAdmin(reviewId));
  };
}

export function createAdminReviewModerationController(
  validation: ModerateValidation,
  service: ReviewControllerService = reviewService,
): RequestHandler {
  return async (request, response) => {
    const { params, body } = validation.getData(request);
    sendSuccess(
      response,
      body.isPublished ? "Review published." : "Review unpublished.",
      await service.setPublished(params.reviewId, body.isPublished, extractAuditContext(request)),
    );
  };
}
