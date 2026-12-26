import { Router } from "express";
import { authenticate } from "../../middleware/authenticate.js";
import { authorizeRoles } from "../../middleware/authorize.js";
import { validate } from "../../middleware/validate.js";
import {
  createAdminReviewGetController,
  createAdminReviewListController,
  createAdminReviewModerationController,
} from "./review.controller.js";
import {
  adminReviewListQuerySchema,
  moderateReviewSchema,
  reviewIdParamsSchema,
} from "./review.schemas.js";

export const adminReviewRoutes: ReturnType<typeof Router> = Router();

const listValidation = validate({ query: adminReviewListQuerySchema });
const reviewValidation = validate({ params: reviewIdParamsSchema });
const moderationValidation = validate({
  params: reviewIdParamsSchema,
  body: moderateReviewSchema,
});

adminReviewRoutes.use(authenticate, authorizeRoles("ADMIN"));
adminReviewRoutes.get("/reviews", listValidation, createAdminReviewListController(listValidation));
adminReviewRoutes.get(
  "/reviews/:reviewId",
  reviewValidation,
  createAdminReviewGetController(reviewValidation),
);
adminReviewRoutes.patch(
  "/reviews/:reviewId/publication",
  moderationValidation,
  createAdminReviewModerationController(moderationValidation),
);
