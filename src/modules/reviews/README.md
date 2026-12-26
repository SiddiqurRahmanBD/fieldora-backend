# Customer reviews

All review routes require authentication. Customer routes are restricted to `CUSTOMER`; administrative routes are restricted to `ADMIN`.

## Customer routes

- `POST /api/v1/customers/me/work-orders/:workOrderId/reviews`
- `GET /api/v1/customers/me/reviews`
- `GET /api/v1/customers/me/reviews/:reviewId`

The customer profile is resolved from the authenticated database user. A review can be created only for a non-deleted WorkOrder owned by that profile when its status is `COMPLETED`. Each WorkOrder has one review, enforced by the existing unique `Review.workOrderId` constraint. A new review starts unpublished. Customers can list and retrieve only reviews attached to their own profile.

The request requires an integer `rating` from 1 through 5. An optional `comment` is trimmed and must contain 1–2,000 characters after trimming. Client-supplied customer IDs and unknown body fields are rejected. Customer review lists support pagination, optional rating filtering, and sorting by creation time or rating.

## Admin routes

- `GET /api/v1/admin/reviews`
- `GET /api/v1/admin/reviews/:reviewId`
- `PATCH /api/v1/admin/reviews/:reviewId/publication` with `{ "isPublished": true }` or `{ "isPublished": false }`

Administrators can filter paginated results by rating, publication state, and WorkOrder ID; retrieve one review; and publish or unpublish it. Moderation uses the existing `Review.isPublished` field. Review responses contain review fields only and do not include customer email, name, or other account data.

Success and error responses use the standard Fieldora envelopes. Invalid input returns `400`, missing or unowned resources return `404`, and duplicate or invalid-state creation returns `409`. No Prisma schema change or migration is required for these routes.
