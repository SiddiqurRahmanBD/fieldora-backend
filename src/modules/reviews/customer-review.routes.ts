import { Router } from "express";
import { authenticate } from "../../middleware/authenticate.js";
import { authorizeRoles } from "../../middleware/authorize.js";
import { validate } from "../../middleware/validate.js";
import {
  createCustomerReviewController,
  createCustomerReviewGetController,
  createCustomerReviewListController,
} from "./review.controller.js";
import {
  createReviewSchema,
  customerReviewListQuerySchema,
  reviewIdParamsSchema,
  workOrderReviewParamsSchema,
} from "./review.schemas.js";

export const customerReviewRoutes: ReturnType<typeof Router> = Router();

const createValidation = validate({
  params: workOrderReviewParamsSchema,
  body: createReviewSchema,
});
const listValidation = validate({ query: customerReviewListQuerySchema });
const reviewValidation = validate({ params: reviewIdParamsSchema });

customerReviewRoutes.use(authenticate, authorizeRoles("CUSTOMER"));
customerReviewRoutes.post(
  "/me/work-orders/:workOrderId/reviews",
  createValidation,
  createCustomerReviewController(createValidation),
);
customerReviewRoutes.get(
  "/me/reviews",
  listValidation,
  createCustomerReviewListController(listValidation),
);
customerReviewRoutes.get(
  "/me/reviews/:reviewId",
  reviewValidation,
  createCustomerReviewGetController(reviewValidation),
);
