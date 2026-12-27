# Fieldora Software Requirements Specification

**Version:** 1.0  
**Date:** 27 December 2026  
**System:** Fieldora Field Service Management  
**Status:** Requirements baseline for the current backend implementation

## 1. Introduction

### 1.1 Purpose

This Software Requirements Specification (SRS) records the current product scope, actors, functional requirements, interfaces, and quality requirements for Fieldora. It is intended for implementation, review, testing, and future frontend integration. It describes the repository implementation and its external dependencies; it does not assert that any external provider or production database has been live-tested.

### 1.2 Product scope

Fieldora coordinates customer service requests, administrative review, technician assignment and scheduling, technician work execution, private work attachments, invoicing, online payment, customer feedback, customer addresses, audit logging, in-app notifications, and role-scoped analytics/reporting. The backend is a TypeScript Express 5 API using Prisma 6 and PostgreSQL. It exposes a versioned REST API (116 documented operations across 97 paths), validates request data with Zod, and publishes OpenAPI 3.1.0 documentation according to deployment configuration.

The backend and a separate Next.js frontend workspace are present. The frontend currently provides the design system, public landing/service/auth pages, in-memory access-token handling with refresh-cookie restoration, and role-gated account workspaces with API-backed list views. It is an initial foundation, not a complete workflow implementation. A production database migration history is not present.

### 1.3 Definitions

| Term | Meaning |
| --- | --- |
| Work Order | Approved service work tracked from assignment through execution and completion. |
| Assignment | Relationship recording a technician's responsibility for a Work Order and acceptance state. |
| Appointment | Scheduled time interval for assigned field work. |
| Attachment | Image metadata and authenticated Cloudinary asset associated with work execution. |
| Production-like | `NODE_ENV=production`, or Vercel Production/Preview as classified by `VERCEL_ENV`. |

## 2. Overall description

### 2.1 Product perspective

The backend is an independently deployable API. PostgreSQL and Prisma persist identity, service catalog, requests, assignments, appointments, work execution, attachments, invoices, payments, and reviews. Optional or external integrations are Google Identity Services, Upstash Redis, Cloudinary, and Stripe Test Mode. Their configuration and mock-tested code do not prove provider availability.

### 2.2 User classes

| Role | Primary capabilities |
| --- | --- |
| CUSTOMER | Register and authenticate, browse services, submit and track requests, view owned work and invoices, pay eligible invoices, and submit feedback for eligible completed work. |
| TECHNICIAN | Authenticate, view assigned work, accept assignments, view appointments, report work progress, upload and manage permitted attachments, and complete eligible work. |
| ADMIN | Manage users and technicians, catalog and service requests, approve or reject requests, assign technicians, schedule appointments, monitor work, manage invoices and payments, and moderate reviews. |

Exactly these three roles are supported. Public registration creates CUSTOMER accounts. Technician accounts are created through an ADMIN-protected onboarding operation.

### 2.3 Operating environment and constraints

- Node.js 20.19 or newer, TypeScript strict mode, Express 5, and Prisma 6.
- PostgreSQL is the intended relational database; no migration history is initialized yet.
- Production-like deployments require independent access and refresh JWT secrets, shared Upstash Redis configuration, and a dedicated rate-limit HMAC secret.
- Stripe is restricted to Test Mode configuration by startup validation.
- Cloudinary attachment operations use authenticated assets and constrained image uploads.
- Vercel compatibility uses the exported Express application; `src/server.ts` owns local HTTP listening.

### 2.4 Assumptions and dependencies

The deployment operator supplies secure environment configuration, a compatible PostgreSQL database, and provider credentials where a feature is enabled. A configured URL does not prove database connectivity. `/health` is a liveness response. `/api/v1/ready` currently checks application configuration and explicitly reports database connectivity as not checked.

## 3. Functional requirements

### 3.1 Identity and access

**FR-AUTH-01:** The system shall support email/password registration and login. Public registration shall create a CUSTOMER only.  
**FR-AUTH-02:** Passwords shall be hashed with the existing Argon2id utility before persistence.  
**FR-AUTH-03:** The system shall issue short-lived access and refresh tokens with configured issuer, audience, and lifetimes. Refresh tokens shall be stored as digests and rotated on refresh.  
**FR-AUTH-04:** The system shall support Google ID-token verification against the configured client ID when Google login is enabled.  
**FR-AUTH-05:** Protected operations shall enforce authentication, role, account state, and resource ownership.  
**FR-AUTH-06:** Only ADMIN shall create TECHNICIAN accounts; the client shall not choose the role. User and TechnicianProfile creation shall be atomic.  
**FR-AUTH-07:** Production-like startup shall require both distinct JWT secrets, each meeting the configured minimum length.

### 3.2 Service request and work lifecycle

**FR-WORK-01:** A CUSTOMER shall create a service request using a valid active service and an address the customer owns. The server shall capture the service price/currency snapshot.  
**FR-WORK-02:** An ADMIN shall review, approve, or reject eligible requests. Approval shall atomically create the Work Order and history records and shall prevent duplicate Work Orders.  
**FR-WORK-03:** An ADMIN shall assign an eligible technician to an eligible Work Order. The technician shall accept or reject a pending assignment according to the defined state transitions.  
**FR-WORK-04:** An ADMIN shall schedule an appointment for eligible accepted work. Application transactions shall validate assignment and scheduling eligibility.  
**FR-WORK-05:** An assigned TECHNICIAN shall record arrival, start work, update progress, submit service reports, and complete work only when business prerequisites are satisfied.  
**FR-WORK-06:** Customers and administrators shall access attachment metadata only within permitted Work Order scope. Technicians shall upload and delete only within their authorized assignments.  
**FR-WORK-07:** Attachments shall accept one JPEG, PNG, or WEBP image up to 5 MiB; upload validation shall include content-signature checks. Assets shall use authenticated Cloudinary delivery.  
**FR-WORK-08:** Work completion shall preserve consistent Work Order, assignment, appointment, and status-history transitions within a database transaction.

### 3.3 Invoices, payments, and feedback

**FR-PAY-01:** Eligible completed work shall support invoice creation from persisted historical pricing and currency.  
**FR-PAY-02:** Customers shall initiate checkout only for eligible invoices and the server shall calculate the outstanding amount. Payment reservations shall use serializable transaction and idempotency behavior.  
**FR-PAY-03:** Stripe webhook processing shall use the exact raw request body and verify the `stripe-signature` using the configured signing secret. The webhook shall not require Bearer authentication.  
**FR-PAY-04:** The webhook shall process only explicitly handled event types and shall preserve payment/invoice state invariants.  
**FR-REV-01:** A customer shall submit no more than one review for an eligible completed Work Order. Reviews shall remain unpublished until administrator moderation.

### 3.4 Customer addresses, audit logs, notifications, and analytics

**FR-ADDR-01:** A CUSTOMER shall create, list, view, update, and soft-delete only their own addresses. Default address selection shall be updated atomically in a serializable transaction.  
**FR-AUDIT-01:** Only ADMIN shall list and retrieve audit logs, with filtering, date ranges, pagination, and sorting. Sensitive metadata fields shall be recursively redacted before persistence and serialization. Domain mutations across users/technicians, service requests, scheduling, work execution, invoices, Stripe payments, reviews, and addresses shall record post-commit audit events without failing the primary operation.  
**FR-NOTIF-01:** Authenticated users (CUSTOMER, TECHNICIAN, ADMIN) shall list, view, mark read (single or all), and delete only their own in-app notifications. ADMIN shall additionally manage notifications across users. Workflow notifications shall be deduplicated via `eventKey` and isolated from primary business operation failures.  
**FR-REP-01:** ADMIN shall access dashboard overview, revenue, service, technician, customer, review, and operational analytics. CUSTOMER and TECHNICIAN shall access strictly their own summary reports. Revenue analytics shall aggregate successful Stripe payments (`provider = "STRIPE"`, `status = "SUCCEEDED"`) grouped by ISO 4217 currency. Date ranges shall be validated and capped at 366 days.

### 3.5 API and operational behavior

**FR-API-01:** Request bodies, parameters, and queries shall be validated with strict or allowlisted schemas and documented in OpenAPI.  
**FR-API-02:** API success and failure responses shall follow the shared response envelope. Validation and business failures shall use appropriate HTTP status codes and stable error codes.  
**FR-API-03:** Authentication, registration, Google login, refresh, password change, Google linking, and general API requests shall use their configured independent rate-limit policies. Production-like policies shall use shared Upstash storage; store errors shall fail closed with a generic 503 response.  
**FR-API-04:** Rate-limit identifiers shall be HMAC-derived before storage. Trusted forwarded IP resolution shall be enabled only by explicit Vercel proxy configuration.  
**FR-API-05:** `/health` shall report process liveness. `/api/v1/ready` shall report configuration readiness without implying database connectivity.

## 4. External interface requirements

### 4.1 HTTP API

The API is JSON over HTTP(S), with versioned operations under `/api/v1`. Multipart image upload is limited to the documented technician attachment endpoint. Stripe webhooks use `POST /api/v1/payments/stripe/webhook` and an unparsed raw JSON body for signature verification. OpenAPI JSON and Swagger UI are served only when enabled by deployment policy or an explicit configuration override.

### 4.2 Data interfaces

Prisma models define relational persistence and standard foreign keys. Custom partial indexes, exclusion constraints, and checks require reviewed PostgreSQL SQL migrations. Cross-table ownership invariants that are not represented as database constraints remain enforced by application services until an approved database design addresses them.

### 4.3 Provider interfaces

- Google: backend verifies Google ID tokens; the client obtains an ID token through the configured Google client.
- Upstash: Redis REST URL and token are used by production-like rate limiting.
- Cloudinary: authenticated upload, deletion, and short-lived private delivery URLs are used for attachment storage.
- Stripe: Test Mode Checkout and signed webhook events are supported by application integration code.

Provider connectivity, credentials, deployment callback configuration, and live event behavior require separate authorized verification.

## 5. Security and privacy requirements

- Passwords and token secrets shall not be returned in API responses.
- Refresh cookies shall be HttpOnly and Secure in Production and Preview; SameSite shall follow validated configuration.
- Production-like deployments shall not use in-memory rate limiting.
- Sensitive IP/user identifiers shall not appear raw in Redis keys.
- Provider failures shall return generic client-facing errors; logs shall exclude query strings and raw error details.
- Upload permissions shall be checked before multipart parsing and again at the service boundary where required.
- Stripe webhook signatures shall be checked against the raw body before accepting events.
- `.env` and deployment secrets shall remain outside tracked documentation and examples.
- Resource access shall be scoped by authenticated identity and role, with ownership checks for customer and technician data.

## 6. Data and state requirements

The Prisma schema is the intended logical data model. It includes users and role profiles, catalog records, addresses, service requests, Work Orders, status history, assignments, availability, appointments, reports, attachments, invoices and lines, payments, reviews, refresh tokens, and related audit records. Monetary values use Prisma Decimal precision. Database constraint drafts include active-assignment uniqueness, appointment overlap exclusion, rating and nonnegative amount checks, and active payment uniqueness. These drafts are not proof that constraints exist in a live database.

Service states shall be changed only through validated transitions in the corresponding services. Transactions shall group dependent writes for approval, assignment/scheduling, payment reservation, and work completion where implemented. External Cloudinary operations cannot be part of a PostgreSQL transaction; cleanup failure and resulting reconciliation needs are documented by the work-execution module.

## 7. Quality requirements

- **Reliability:** Database-backed operations shall use transactions and bounded retry handling for supported serialization conflicts.
- **Security:** Strict input validation, role authorization, ownership checks, secure token handling, webhook signature verification, and fail-closed production rate limiting are required.
- **Performance:** List operations shall be paginated with bounded page sizes and allowlisted sorting/filtering.
- **Maintainability:** TypeScript strict mode, module-level service/controller/route separation, shared response helpers, and automated tests are required.
- **Observability:** Request IDs and sanitized structured logs shall be available without recording query strings or raw secrets/provider errors.
- **Compatibility:** OpenAPI must match the runtime route, validation, authentication, response, and error contract.
- **Availability:** Vercel serverless instances shall avoid process-local production rate limits and application-startup database connections.
- **Accessibility and responsive UI:** These apply to the planned frontend but cannot be verified until that frontend exists.

## 8. Acceptance and verification

The backend has automated unit, service, middleware, route, and OpenAPI tests. Tests using fake Prisma state or mocked Cloudinary/Stripe adapters are not real database or provider integration tests. Full-stack acceptance requires the separately implemented frontend, an authorized test database, Stripe Test Mode verification, Google OAuth configuration, and provider-specific smoke tests.

Current migration acceptance is blocked: Prisma Client 6.19.0 is installed, but the matching local Prisma schema-engine binary required by the installed CLI is unavailable. A prior CLI version check attempted to request a checksum and failed before downloading any resource. No baseline was generated, no SQL was run, and no database was contacted. The migration baseline must be generated and reviewed in a controlled environment containing the exact matching engine.

## 9. Traceability summary

| Requirement group | Primary implementation area | Verification status |
| --- | --- | --- |
| Identity and access | `src/modules/auth`, `src/modules/users`, middleware | Automated tests present; external Google flow requires separate live configuration test. |
| Work lifecycle | service requests, scheduling, work execution modules | Service and route tests present; PostgreSQL concurrency constraints require migrations. |
| Attachments | `src/modules/work-execution`, `src/lib/cloudinary.ts` | Mocked adapter and service/route tests; live provider test is separate. |
| Invoice/payment | `src/modules/invoices`, `src/modules/payments` | Automated mocked tests; Stripe Test Mode requires authorized provider verification. |
| Customer addresses | `src/modules/addresses` | Automated unit, transaction, and route tests present. |
| Audit logs | `src/modules/audit` | Read API, post-commit integration, redaction, and route tests present. |
| Notifications | `src/modules/notifications` | CRUD, read-state, deduplication, workflow integration, and route tests present. |
| Reports & Analytics | `src/modules/reports` | Admin/customer/technician report aggregation, date-range, RBAC, and OpenAPI tests present. |
| API contract | `src/openapi`, shared validation and response helpers | OpenAPI 3.1.0 (116 operations, 97 paths), integration, and contract tests present. |
| Database deployment | `prisma/schema.prisma`, SQL drafts | Migration history absent; offline baseline blocked by missing engine. |
| Frontend | sibling `fieldora-frontend` workspace | Initial Next.js pages and role workspaces created; package installation, frontend build, and workflow completion remain outstanding. |

