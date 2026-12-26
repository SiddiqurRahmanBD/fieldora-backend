import { openApiRegistry } from "../registry.js";
import { bearerRoles, operationResponses, parameterRef, requestSchemaRef } from "./helpers.js";

openApiRegistry.registerPath({
  method: "post",
  path: "/api/v1/customers/me/work-orders/{workOrderId}/reviews",
  operationId: "createMyWorkOrderReview",
  tags: ["Reviews"],
  summary: "Review a completed work order",
  description:
    "CUSTOMER only. The customer profile is derived from the authenticated user. The work order must belong to that customer and be COMPLETED. One review is allowed per work order; new reviews are unpublished until admin moderation.",
  ...bearerRoles(["CUSTOMER"]),
  parameters: [parameterRef("WorkOrderIdPathParameter")],
  request: {
    body: {
      required: true,
      content: { "application/json": { schema: requestSchemaRef("CreateReviewRequest") } },
    },
  },
  responses: operationResponses("ReviewCreated", 201, [400, 401, 403, 404, 409, 500]),
});

openApiRegistry.registerPath({
  method: "get",
  path: "/api/v1/customers/me/reviews",
  operationId: "listMyReviews",
  tags: ["Reviews"],
  summary: "List my reviews",
  description:
    "Returns only reviews belonging to the authenticated customer's profile, including unpublished reviews. Pagination defaults to page 1 and pageSize 20, capped at 100.",
  ...bearerRoles(["CUSTOMER"]),
  parameters: [
    parameterRef("PageQueryParameter"),
    parameterRef("PageSizeQueryParameter"),
    parameterRef("ReviewRatingQueryParameter"),
    parameterRef("ReviewSortByQueryParameter"),
    parameterRef("DescendingSortOrderQueryParameter"),
  ],
  responses: operationResponses("ReviewListSuccess", 200, [400, 401, 403, 404, 500]),
});

openApiRegistry.registerPath({
  method: "get",
  path: "/api/v1/customers/me/reviews/{reviewId}",
  operationId: "getMyReview",
  tags: ["Reviews"],
  summary: "Get one of my reviews",
  description: "A review is returned only when it belongs to the authenticated customer's profile.",
  ...bearerRoles(["CUSTOMER"]),
  parameters: [parameterRef("ReviewIdPathParameter")],
  responses: operationResponses("ReviewSuccess", 200, [400, 401, 403, 404, 500]),
});

openApiRegistry.registerPath({
  method: "get",
  path: "/api/v1/admin/reviews",
  operationId: "adminListReviews",
  tags: ["Reviews"],
  summary: "List reviews for moderation",
  description:
    "ADMIN only. Supports filtering by rating, publication state, and work order, plus pagination and sorting.",
  ...bearerRoles(["ADMIN"]),
  parameters: [
    parameterRef("PageQueryParameter"),
    parameterRef("PageSizeQueryParameter"),
    parameterRef("ReviewRatingQueryParameter"),
    parameterRef("ReviewPublicationQueryParameter"),
    parameterRef("ReviewWorkOrderIdQueryParameter"),
    parameterRef("ReviewSortByQueryParameter"),
    parameterRef("DescendingSortOrderQueryParameter"),
  ],
  responses: operationResponses("ReviewListSuccess", 200, [400, 401, 403, 500]),
});

openApiRegistry.registerPath({
  method: "get",
  path: "/api/v1/admin/reviews/{reviewId}",
  operationId: "adminGetReview",
  tags: ["Reviews"],
  summary: "Get a review for moderation",
  ...bearerRoles(["ADMIN"]),
  parameters: [parameterRef("ReviewIdPathParameter")],
  responses: operationResponses("ReviewSuccess", 200, [400, 401, 403, 404, 500]),
});

openApiRegistry.registerPath({
  method: "patch",
  path: "/api/v1/admin/reviews/{reviewId}/publication",
  operationId: "adminSetReviewPublication",
  tags: ["Reviews"],
  summary: "Publish or unpublish a review",
  description: "ADMIN only. Publication is controlled by the existing Review.isPublished field.",
  ...bearerRoles(["ADMIN"]),
  parameters: [parameterRef("ReviewIdPathParameter")],
  request: {
    body: {
      required: true,
      content: { "application/json": { schema: requestSchemaRef("ModerateReviewRequest") } },
    },
  },
  responses: operationResponses("ReviewSuccess", 200, [400, 401, 403, 404, 500]),
});
