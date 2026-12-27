# Reports & Analytics

Read-only analytics and reporting module backed by existing Prisma models. No schema changes, migrations, or new external dependencies are required.

## Endpoints and permissions

### Administrator (`ADMIN` only)

Mounted under `/api/v1/admin/reports`:

- `GET /api/v1/admin/reports/overview` — dashboard overview across customers, technicians, service requests, work orders, appointments, invoices, payments, and revenue grouped by currency.
- `GET /api/v1/admin/reports/revenue` — currency-aware revenue trends (`groupBy=day|week|month|year`, optional `startDate`, `endDate`, `currency`).
- `GET /api/v1/admin/reports/services` — service request status distribution, completed/cancelled totals, and paginated most-requested services.
- `GET /api/v1/admin/reports/technicians` — paginated technician workload, completed work orders, declined assignments, and appointment statistics.
- `GET /api/v1/admin/reports/customers` — customer registration trends and paginated most-active customers with request status breakdowns.
- `GET /api/v1/admin/reports/reviews` — total/published/unpublished review counts, average rating (`null` when empty), and 1–5 star rating distribution.
- `GET /api/v1/admin/reports/operations` — work order completion trends, appointment trends, and request approval/rejection trends (`groupBy=day|week|month|year`).

### Customer (`CUSTOMER` only)

Mounted under `/api/v1/customers/me/reports`:

- `GET /api/v1/customers/me/reports/summary` — own service request counts, work order history summary, invoice summary, currency-grouped total paid (successful Stripe payments only), and review summary.

### Technician (`TECHNICIAN` only)

Mounted under `/api/v1/technicians/me/reports`:

- `GET /api/v1/technicians/me/reports/summary` — own availability, assignment counts, completed work orders, appointment statistics, and current workload summary.

## Calculation and validation rules

- **Revenue definition:** Only payments with `provider = "STRIPE"` and `status = "SUCCEEDED"` count as revenue. `PENDING`, `PROCESSING`, `FAILED`, `CANCELLED`, `REFUNDED`, and `PARTIALLY_REFUNDED` payments are excluded.
- **Currency-aware aggregation:** Monetary totals are never summed across different currencies; they are grouped by 3-letter ISO 4217 currency code using `Prisma.Decimal` and serialized with two decimal places (`.toFixed(2)`).
- **Date ranges:** `startDate` and `endDate` must be ISO 8601 UTC datetimes, with `endDate >= startDate` and a maximum span of `366` days.
- **Empty datasets:** Counts default to `0`, lists default to `[]`, and `averageRating` is `null` when there are no reviews.
- **Ownership isolation:** Customer and technician summary endpoints always resolve profile identity from `request.authenticatedUser.id`; client-supplied user/profile IDs are never accepted.
- **RBAC:** Enforced strictly for the three roles (`CUSTOMER`, `TECHNICIAN`, `ADMIN`).
