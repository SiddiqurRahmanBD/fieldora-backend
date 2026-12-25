# Technician assignment and scheduling

## Routes

All `/api/v1/admin/...` routes below require the existing database-backed authentication middleware and `ADMIN` role:

- `GET /admin/technicians` — paginated technician discovery; supports `skillId`, profile `isAvailable`, search, and allowlisted sorting.
- `GET /admin/technicians/:technicianProfileId` and `GET /admin/technicians/:technicianProfileId/availability`.
- `POST /admin/work-orders/:workOrderId/assignments`, `GET /admin/work-orders/:workOrderId/assignments`, and `PATCH /admin/assignments/:assignmentId/reassign`.
- `POST /admin/work-orders/:workOrderId/appointments`, `GET /admin/work-orders/:workOrderId/appointments`, and `PATCH /admin/appointments/:appointmentId/reschedule`.
- `PATCH /admin/work-orders/:workOrderId/cancel` performs the supported `SCHEDULED` to `CANCELLED` transition and cancels its active appointments and assignments in the same transaction.

All `/api/v1/technicians/me/...` routes require authentication and the `TECHNICIAN` role. They list the authenticated technician's assignments/appointments and allow that technician to accept or decline only their own pending assignment. User and technician profile IDs are derived from the verified authentication context for self-service routes.

Inputs use strict Zod objects, UUID validation, bounded pagination, and UTC timestamps. Writes return the shared API envelope; list routes use the shared pagination envelope.

## Transactions and constraints

Assignment creation, reassignment, appointment creation, rescheduling, and work-order cancellation use serializable Prisma transactions with bounded retries for PostgreSQL serialization failures. Reassignment closes the old assignment and its scheduled appointments before inserting a new pending assignment, preserving old rows. Rescheduling cancels the previous appointment and inserts a replacement. Scheduling an approved work order updates it to `SCHEDULED` and inserts status history atomically. Cancellation records `cancelledAt`, cancels active appointments/assignments, and inserts status history atomically.

The checked-in `fieldora_custom_constraints.sql` draft already defines the partial unique index `Assignment_one_active_per_work_order` for `PENDING`/`ACCEPTED` assignments and the GiST exclusion constraint `Appointment_no_overlapping_active_technician` for active appointment ranges. The application does not add duplicate SQL. These constraints are drafts; this code cannot establish whether they are installed in a deployed database. Run the separate preflight and have an operator review/apply the approved constraint migration before relying on database-level protection against concurrent duplicate assignments or overlapping appointments. The API also performs serializable transaction checks and maps database conflicts to HTTP 409.

Appointments require an accepted assignment for the same work order, and the technician identity is copied from that assignment. The half-open overlap check (`existing.start < requested.end` and `existing.end > requested.start`) permits back-to-back bookings.

## Weekly availability and timezones

`TechnicianAvailability.dayOfWeek` uses Sunday `0`, Monday `1`, Tuesday `2`, Wednesday `3`, Thursday `4`, Friday `5`, and Saturday `6`. `startMinute` is inclusive and `endMinute` is exclusive, measured from local midnight. Availability windows are local-time windows and must use a canonical IANA timezone identifier such as `Asia/Dhaka`, `Europe/London`, or `America/New_York`. The reusable strict Zod schema validates this shape for availability writes; this module currently exposes read-only availability routes.

Appointment request timestamps must be UTC ISO strings ending in `Z`. Scheduling converts each instant using the timezone in the configured availability rows; it does not use the server's local timezone. The full appointment duration must fit inside an availability row on every local day it touches. Overnight coverage is represented by two rows: the first day ending at minute `1440`, and the next day beginning at minute `0`.

Adjacent and overlapping rows for the same local day and timezone are merged before coverage is checked. The appointment is accepted only if the union covers the entire local-day segment without a gap.

Appointment duration is limited to 24 hours. This is enforced by request validation and again before opening the scheduling transaction.

The DST policy scans UTC instants at one-minute intervals and rejects an appointment if a changed UTC offset is observed in its half-open interval. The interval includes a transition at its start and excludes one exactly at its end. Node's built-in `Intl.DateTimeFormat` converts IANA zones but does not expose transition enumeration, and the repository has no timezone library dependency. Therefore this scan cannot prove an unconditional guarantee: a changed offset that begins and ends between two samples could be missed. The 24-hour limit bounds the scan, and tests cover spring-forward, fall-back, and exact-boundary behavior.

Existing `dayOfWeek` values are not rewritten. Before relying on existing rows, verify operationally that they already follow the Sunday-zero convention; the custom SQL draft only bounds values to `0–6` and cannot infer their meaning. No schema fields or migration were added.

## Schema limits

The schema does not relate required skills to a Service or WorkOrder, so skill-based technician filtering is available, but service-to-technician skill compatibility cannot be validated without a schema/workflow change.
