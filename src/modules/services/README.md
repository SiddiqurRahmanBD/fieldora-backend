# Service catalog

## Admin endpoints

All `/admin` catalog routes use `authenticate` followed by `authorizeRoles("ADMIN")`.

- `/api/v1/admin/service-categories`: `POST`, `GET`
- `/api/v1/admin/service-categories/:categoryId`: `GET`, `PATCH`, `DELETE`
- `/api/v1/admin/services`: `POST`, `GET`
- `/api/v1/admin/services/:serviceId`: `GET`, `PATCH`, `DELETE`
- `/api/v1/admin/services/:serviceId/status`: `PATCH` with `{ "isActive": boolean }`

Category deletion is a soft deletion and is rejected while any service row references the category. Service deletion also deactivates and soft-deletes the row, retaining service request and work-order relations. Moving a service to another category is rejected once request or work-order history exists.

## Public discovery

- `GET /api/v1/service-categories`
- `GET /api/v1/services`
- `GET /api/v1/services/:serviceId`

Discovery returns active, non-deleted services whose categories are also active and non-deleted. Search, pagination, category filtering, and sorting use validated query schemas and explicit sort allowlists.

Prices are accepted as decimal strings, validated for the existing `Decimal(12, 2)` range, and persisted using Prisma Decimal. No floating-point calculation is used.
