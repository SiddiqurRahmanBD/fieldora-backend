import assert from "node:assert/strict";
import { test } from "node:test";
import { Prisma } from "@prisma/client";
import { createCustomerAddressService } from "../dist/modules/addresses/address.service.js";
import { createInvoiceService } from "../dist/modules/invoices/invoice.service.js";
import { createPaymentService } from "../dist/modules/payments/payment.service.js";
import { createReviewService } from "../dist/modules/reviews/review.service.js";
import { createSchedulingService } from "../dist/modules/scheduling/scheduling.service.js";
import { createServiceRequestService } from "../dist/modules/service-requests/service-request.service.js";
import { createUserService } from "../dist/modules/users/user.service.js";
import { createWorkExecutionService } from "../dist/modules/work-execution/work-execution.service.js";

const adminId = "a5be1055-e760-4074-8d52-ea66bc57e701";
const customerUserId = "b604f2ef-4f82-4e68-86a2-961e99dcf102";
const customerProfileId = "c715f3f0-5a93-4f79-97b3-072f00edf103";
const techUserId = "d826f4f1-6b04-4f80-a8c4-183f00edf104";
const techProfileId = "e937f5f2-7c15-4f91-b9d5-294f00edf105";
const otherTechProfileId = "f048f6f3-8d26-4fa2-cae6-305f00edf106";
const requestId = "11111111-1111-4111-8111-111111111111";
const workOrderId = "22222222-2222-4222-8222-222222222222";
const assignmentId = "33333333-3333-4333-8333-333333333333";
const newAssignmentId = "33333333-3333-4333-8333-333333333334";
const appointmentId = "44444444-4444-4444-8444-444444444444";
const newAppointmentId = "44444444-4444-4444-8444-444444444445";
const invoiceId = "55555555-5555-4555-8555-555555555555";
const paymentId = "66666666-6666-4666-8666-666666666666";
const reviewId = "77777777-7777-4777-8777-777777777777";
const addressId = "88888888-8888-4888-8888-888888888888";
const reportId = "99999999-9999-4999-8999-999999999999";

const auditContext = {
  actorId: adminId,
  requestId: "req-audit-1",
  ipAddress: "203.0.113.10",
};

function createAuditCapture(options = {}) {
  const entries = [];
  const auditLog = {
    async create(args) {
      if (options.fail) {
        throw new Error("audit store unavailable");
      }
      entries.push(args.data);
      return { id: "audit-1", ...args.data };
    },
  };
  return { entries, auditLog };
}

test("user management emits sanitized audit events and ignores failed status updates", async () => {
  const audit = createAuditCapture();
  let targetStatus = "ACTIVE";
  const prisma = {
    auditLog: audit.auditLog,
    user: {
      async findFirst(args) {
        if (args.where.email) return null;
        return { id: techUserId, role: "TECHNICIAN", status: targetStatus };
      },
      async create(args) {
        return {
          id: techUserId,
          email: args.data.email,
          emailVerified: false,
          firstName: args.data.firstName,
          lastName: args.data.lastName,
          phone: null,
          role: "TECHNICIAN",
          status: "ACTIVE",
          createdAt: new Date(),
          updatedAt: new Date(),
        };
      },
      async count() {
        return 2;
      },
      async updateMany(args) {
        targetStatus = args.data.status;
        return { count: 1 };
      },
      async findUnique() {
        return {
          id: techUserId,
          email: "tech@fieldora.local",
          emailVerified: false,
          firstName: "Tariq",
          lastName: "Hasan",
          phone: null,
          role: "TECHNICIAN",
          status: targetStatus,
          createdAt: new Date(),
          updatedAt: new Date(),
        };
      },
    },
    technicianProfile: {
      async create() {
        return {
          id: techProfileId,
          bio: null,
          experienceYears: 3,
          hourlyRate: new Prisma.Decimal("50.00"),
          serviceArea: null,
          isAvailable: true,
          createdAt: new Date(),
          updatedAt: new Date(),
        };
      },
      async updateMany() {
        return { count: 1 };
      },
      async findUnique() {
        return {
          id: techProfileId,
          bio: null,
          experienceYears: 3,
          hourlyRate: new Prisma.Decimal("75.00"),
          serviceArea: null,
          isAvailable: true,
          createdAt: new Date(),
          updatedAt: new Date(),
        };
      },
    },
    $transaction: async (callback) => callback(prisma),
  };

  const service = createUserService({
    getPrismaClient: () => prisma,
    hashPassword: async () => "hashed-secret",
    verifyPassword: async () => true,
  });

  await service.createTechnician(
    {
      email: "tech@fieldora.local",
      password: "SuperSecretPassword1!",
      firstName: "Tariq",
      lastName: "Hasan",
    },
    auditContext,
  );
  await service.updateUserStatus(techUserId, "SUSPENDED", auditContext);
  await service.updateTechnicianHourlyRate(techUserId, { hourlyRate: "75.00" }, auditContext);

  assert.deepEqual(
    audit.entries.map((entry) => entry.action),
    ["TECHNICIAN_CREATED", "USER_STATUS_UPDATED", "TECHNICIAN_RATE_UPDATED"],
  );
  assert.equal(audit.entries[0].actorId, adminId);
  assert.equal(audit.entries[0].requestId, "req-audit-1");
  assert.equal(audit.entries[0].metadata.password, undefined);
  assert.equal(audit.entries[0].metadata.email, undefined);
  assert.deepEqual(audit.entries[1].metadata, {
    role: "TECHNICIAN",
    previousStatus: "ACTIVE",
    newStatus: "SUSPENDED",
  });
  assert.deepEqual(audit.entries[2].metadata, {
    userId: techUserId,
    hourlyRate: "75.00",
  });

  // Failing mutation must not emit a success audit event.
  prisma.user.findFirst = async () => null;
  await assert.rejects(() => service.updateUserStatus(techUserId, "ACTIVE", auditContext));
  assert.equal(audit.entries.length, 3);
});

test("service request approve/reject emit audit events without leaking rejection reason", async () => {
  const audit = createAuditCapture();
  const status = { value: "REQUESTED" };
  const prisma = {
    auditLog: audit.auditLog,
    serviceRequest: {
      async findFirst() {
        return {
          id: requestId,
          customerId: customerProfileId,
          serviceId: "svc-1",
          addressId,
          serviceNameSnapshot: "AC Repair",
          servicePriceSnapshot: new Prisma.Decimal("120.00"),
          currencySnapshot: "USD",
          addressSnapshot: { line1: "Secret Street 123" },
          priority: "NORMAL",
          status: status.value,
        };
      },
      async updateMany(args) {
        if (status.value !== "REQUESTED") return { count: 0 };
        status.value = args.data.status;
        return { count: 1 };
      },
      async findUnique() {
        return { id: requestId, status: status.value };
      },
    },
    workOrder: {
      async create() {
        return {
          id: workOrderId,
          workOrderNumber: "WO-1234",
          serviceRequestId: requestId,
          status: "APPROVED",
        };
      },
    },
    serviceRequestStatusHistory: {
      async create() {
        return { id: "h1" };
      },
    },
    workOrderStatusHistory: {
      async create() {
        return { id: "h2" };
      },
    },
    $transaction: async (callback) => callback(prisma),
  };

  const service = createServiceRequestService({ getPrismaClient: () => prisma });
  await service.approve(requestId, adminId, auditContext);
  assert.equal(audit.entries.length, 1);
  assert.equal(audit.entries[0].action, "SERVICE_REQUEST_APPROVED");
  assert.equal(audit.entries[0].metadata.workOrderId, workOrderId);

  // Already approved -> fails, no new audit event.
  await assert.rejects(() => service.approve(requestId, adminId, auditContext));
  assert.equal(audit.entries.length, 1);

  status.value = "REQUESTED";
  await service.reject(requestId, adminId, { reason: "Private customer note" }, auditContext);
  assert.equal(audit.entries.length, 2);
  assert.equal(audit.entries[1].action, "SERVICE_REQUEST_REJECTED");
  assert.equal(audit.entries[1].metadata.reason, undefined);
});

test("scheduling emits assignment, reassignment, appointment, status change, and cancel events", async () => {
  const audit = createAuditCapture();
  const startsAt = new Date("2026-12-29T09:00:00.000Z");
  const endsAt = new Date("2026-12-29T10:00:00.000Z");
  const laterStart = new Date("2026-12-29T11:00:00.000Z");
  const laterEnd = new Date("2026-12-29T12:00:00.000Z");

  let workOrderStatus = "APPROVED";
  const prisma = {
    auditLog: audit.auditLog,
    technicianProfile: {
      async findFirst() {
        return {
          id: techProfileId,
          isAvailable: true,
          availability: [{ dayOfWeek: 2, startMinute: 0, endMinute: 1440, timezone: "UTC" }],
        };
      },
    },
    workOrder: {
      async findFirst() {
        return {
          id: workOrderId,
          status: workOrderStatus,
          workOrderNumber: "WO-1",
          deletedAt: null,
        };
      },
      async updateMany(args) {
        workOrderStatus = args.data.status;
        return { count: 1 };
      },
      async findUnique() {
        return {
          id: workOrderId,
          workOrderNumber: "WO-1",
          status: workOrderStatus,
          cancelledAt: new Date(),
        };
      },
    },
    workOrderStatusHistory: {
      async create() {
        return { id: "h1" };
      },
    },
    assignment: {
      async findFirst(args) {
        if (args.where.status?.in) {
          if (args.where.id === assignmentId) {
            return {
              id: assignmentId,
              workOrderId,
              technicianProfileId: techProfileId,
              status: "ACCEPTED",
              workOrder: { status: workOrderStatus, deletedAt: null },
            };
          }
          return null;
        }
        return { id: assignmentId, technicianProfileId: techProfileId };
      },
      async create(args) {
        return {
          id: args.data.technicianProfileId === otherTechProfileId ? newAssignmentId : assignmentId,
          workOrderId,
          technicianProfileId: args.data.technicianProfileId,
          status: "PENDING",
        };
      },
      async updateMany() {
        return { count: 1 };
      },
    },
    appointment: {
      async findMany() {
        return [{ id: appointmentId, status: "SCHEDULED" }];
      },
      async findFirst(args) {
        if (args.where.startsAt) return null;
        return {
          id: appointmentId,
          workOrderId,
          assignmentId,
          technicianProfileId: techProfileId,
          status: "SCHEDULED",
          notes: null,
        };
      },
      async create(args) {
        return {
          id:
            args.data.startsAt.getTime() === laterStart.getTime()
              ? newAppointmentId
              : appointmentId,
          workOrderId,
          assignmentId,
          technicianProfileId: techProfileId,
          startsAt: args.data.startsAt,
          endsAt: args.data.endsAt,
          status: "SCHEDULED",
        };
      },
      async updateMany() {
        return { count: 1 };
      },
    },
    $transaction: async (callback) => callback(prisma),
  };

  const service = createSchedulingService({ getPrismaClient: () => prisma });
  await service.createAssignment(
    workOrderId,
    adminId,
    { technicianProfileId: techProfileId },
    auditContext,
  );
  await service.createAppointment(
    workOrderId,
    adminId,
    { assignmentId, startsAt, endsAt },
    auditContext,
  );
  await service.rescheduleAppointment(
    appointmentId,
    adminId,
    { startsAt: laterStart, endsAt: laterEnd },
    auditContext,
  );
  await service.reassignAssignment(
    assignmentId,
    adminId,
    { technicianProfileId: otherTechProfileId },
    auditContext,
  );
  await service.cancelWorkOrder(workOrderId, adminId, { note: "Customer asked" }, auditContext);

  assert.deepEqual(
    audit.entries.map((entry) => entry.action),
    [
      "ASSIGNMENT_CREATED",
      "APPOINTMENT_CREATED",
      "WORK_ORDER_STATUS_CHANGED",
      "APPOINTMENT_RESCHEDULED",
      "ASSIGNMENT_REASSIGNED",
      "APPOINTMENT_CANCELLED",
      "WORK_ORDER_CANCELLED",
    ],
  );
  assert.equal(audit.entries[2].metadata.previousStatus, "APPROVED");
  assert.equal(audit.entries[2].metadata.newStatus, "SCHEDULED");
  assert.equal(audit.entries[5].metadata.reason, "assignment_reassigned");
  assert.equal(audit.entries[6].metadata.newStatus, "CANCELLED");
});

test("work execution emits start and completion audit events", async () => {
  const audit = createAuditCapture();
  let status = "SCHEDULED";
  let appointmentStatus = "SCHEDULED";
  const prisma = {
    auditLog: audit.auditLog,
    technicianProfile: {
      async findFirst() {
        return { id: techProfileId };
      },
    },
    workOrder: {
      async findFirst() {
        return {
          id: workOrderId,
          status,
          assignments: [
            { id: assignmentId, technicianProfileId: techProfileId, status: "ACCEPTED" },
          ],
          appointments: [
            {
              id: appointmentId,
              assignmentId,
              technicianProfileId: techProfileId,
              status: appointmentStatus,
            },
          ],
          statusHistory: [],
        };
      },
      async updateMany(args) {
        status = args.data.status;
        return { count: 1 };
      },
    },
    assignment: {
      async updateMany() {
        return { count: 1 };
      },
    },
    appointment: {
      async findFirst() {
        return { id: appointmentId, status: appointmentStatus };
      },
      async updateMany(args) {
        appointmentStatus = args.data.status;
        return { count: 1 };
      },
    },
    serviceReport: {
      async findFirst() {
        return { id: reportId };
      },
    },
    workOrderStatusHistory: {
      async findMany() {
        return [{ metadata: { event: "TECHNICIAN_ARRIVED", assignmentId } }];
      },
      async create() {
        return { id: "hist-1" };
      },
    },
    $transaction: async (callback) => callback(prisma),
  };

  const service = createWorkExecutionService({ getPrismaClient: () => prisma });
  await service.start(techUserId, workOrderId, {
    actorId: techUserId,
    requestId: "req-w1",
    ipAddress: "127.0.0.1",
  });
  await service.complete(techUserId, workOrderId, {
    actorId: techUserId,
    requestId: "req-w2",
    ipAddress: "127.0.0.1",
  });

  assert.deepEqual(
    audit.entries.map((entry) => entry.action),
    ["WORK_ORDER_STARTED", "WORK_ORDER_COMPLETED"],
  );
  assert.equal(audit.entries[0].actorId, techUserId);
  assert.equal(audit.entries[1].metadata.reportId, reportId);
});

test("invoices, payments, reviews, and addresses emit sanitized audit events and survive audit failures", async () => {
  const audit = createAuditCapture();
  const baseInvoice = {
    id: invoiceId,
    workOrderId,
    customerProfileId,
    invoiceNumber: "INV-TEST-1",
    status: "DRAFT",
    subtotal: new Prisma.Decimal("100.00"),
    tax: new Prisma.Decimal("0.00"),
    discountAmount: new Prisma.Decimal("0.00"),
    total: new Prisma.Decimal("100.00"),
    paidAmount: new Prisma.Decimal("0.00"),
    currency: "USD",
    issuedAt: null,
    dueAt: null,
    paidAt: null,
    createdAt: new Date(),
    updatedAt: new Date(),
    lines: [],
    payments: [],
    workOrder: {
      id: workOrderId,
      workOrderNumber: "WO-1",
      serviceNameSnapshot: "Repair",
      status: "COMPLETED",
    },
    customer: {
      id: customerProfileId,
      user: { id: customerUserId, firstName: "A", lastName: "B", email: "a@b.test" },
    },
  };
  const invoicePrisma = {
    auditLog: audit.auditLog,
    workOrder: {
      async findUnique() {
        return {
          id: workOrderId,
          customerId: customerProfileId,
          serviceNameSnapshot: "Repair",
          agreedPrice: new Prisma.Decimal("100.00"),
          currency: "USD",
          status: "COMPLETED",
          cancelledAt: null,
          deletedAt: null,
          invoice: null,
        };
      },
    },
    invoice: {
      async create() {
        return baseInvoice;
      },
      async updateMany(args) {
        baseInvoice.status = args.data.status;
        return { count: 1 };
      },
      async findUnique() {
        return baseInvoice;
      },
    },
    invoiceLine: {
      async deleteMany() {
        return { count: 0 };
      },
      async createMany() {
        return { count: 0 };
      },
    },
    customerProfile: {
      async findUnique() {
        return { id: customerProfileId };
      },
    },
    $transaction: async (callback) => callback(invoicePrisma),
  };
  const invoiceService = createInvoiceService({ getPrismaClient: () => invoicePrisma });
  await invoiceService.generate(
    workOrderId,
    { tax: "0.00", discountAmount: "0.00", additionalLines: [] },
    auditContext,
  );
  await invoiceService.finalize(invoiceId, auditContext);
  await invoiceService.cancel(invoiceId, auditContext);

  // Payment webhook success
  const paymentRecord = {
    id: paymentId,
    invoiceId,
    customerProfileId,
    provider: "STRIPE",
    status: "PROCESSING",
    amount: new Prisma.Decimal("100.00"),
    currency: "USD",
    providerSessionId: "cs_test_1",
    providerPaymentId: "pi_test_1",
  };
  const paymentPrisma = {
    auditLog: audit.auditLog,
    customerProfile: {
      async findUnique() {
        return { id: customerProfileId };
      },
    },
    invoice: {
      async findUnique() {
        return {
          id: invoiceId,
          currency: "USD",
          total: new Prisma.Decimal("100.00"),
          paidAmount: new Prisma.Decimal("0.00"),
          status: "UNPAID",
        };
      },
      async updateMany() {
        return { count: 1 };
      },
    },
    payment: {
      async findUnique() {
        return paymentRecord;
      },
      async updateMany(args) {
        paymentRecord.status = args.data.status;
        return { count: 1 };
      },
    },
    paymentEvent: {
      async create() {
        return { id: "pe-1" };
      },
      async findUnique() {
        return null;
      },
    },
    $transaction: async (callback) => callback(paymentPrisma),
  };
  const paymentService = createPaymentService({
    getPrismaClient: () => paymentPrisma,
    getStripeClient: () => ({}),
    getConfiguration: () => ({
      secretKey: undefined,
      webhookSecret: undefined,
      successUrl: undefined,
      cancelUrl: undefined,
    }),
  });
  await paymentService.processWebhookEvent(
    {
      id: "evt_1",
      type: "checkout.session.completed",
      created: 1700000000,
      data: {
        object: {
          id: "cs_test_1",
          mode: "payment",
          payment_status: "paid",
          payment_intent: "pi_test_1",
          currency: "usd",
          amount_total: 10000,
          metadata: { paymentId, invoiceId },
        },
      },
    },
    { actorId: null, requestId: "req-wh-1", ipAddress: "198.51.100.1" },
  );

  // Review submit + moderate
  const reviewPrisma = {
    auditLog: audit.auditLog,
    customerProfile: {
      async findUnique() {
        return { id: customerProfileId };
      },
    },
    workOrder: {
      async findFirst() {
        return { id: workOrderId, status: "COMPLETED" };
      },
    },
    review: {
      async findUnique() {
        return null;
      },
      async create(args) {
        return {
          id: reviewId,
          workOrderId,
          rating: args.data.rating,
          comment: args.data.comment ?? null,
          isPublished: false,
          createdAt: new Date(),
          updatedAt: new Date(),
        };
      },
      async update(args) {
        return {
          id: reviewId,
          workOrderId,
          rating: 5,
          comment: "Great!",
          isPublished: args.data.isPublished,
          createdAt: new Date(),
          updatedAt: new Date(),
        };
      },
    },
    $transaction: async (callback) => callback(reviewPrisma),
  };
  const reviewService = createReviewService({ getPrismaClient: () => reviewPrisma });
  await reviewService.create(customerUserId, workOrderId, {
    rating: 5,
    comment: "Private feedback",
  });
  await reviewService.setPublished(reviewId, true, auditContext);

  // Address CRUD with failing audit store — primary operations must still succeed.
  const failingAudit = createAuditCapture({ fail: true });
  const addressPrisma = {
    auditLog: failingAudit.auditLog,
    customerProfile: {
      async findUnique() {
        return { id: customerProfileId };
      },
    },
    address: {
      async create(args) {
        return {
          id: addressId,
          label: null,
          line1: args.data.line1,
          line2: null,
          city: args.data.city,
          region: null,
          postalCode: null,
          countryCode: args.data.countryCode,
          latitude: null,
          longitude: null,
          isDefault: args.data.isDefault,
          createdAt: new Date(),
          updatedAt: new Date(),
        };
      },
      async findFirst() {
        return {
          id: addressId,
          label: null,
          line1: "12 Garden Rd",
          line2: null,
          city: "Dhaka",
          region: null,
          postalCode: null,
          countryCode: "BD",
          latitude: null,
          longitude: null,
          isDefault: true,
          createdAt: new Date(),
          updatedAt: new Date(),
        };
      },
      async updateMany() {
        return { count: 1 };
      },
    },
    $transaction: async (callback) => callback(addressPrisma),
  };
  const addressService = createCustomerAddressService({ getPrismaClient: () => addressPrisma });
  const createdAddress = await addressService.create(customerUserId, {
    line1: "12 Garden Rd",
    city: "Dhaka",
    countryCode: "BD",
    isDefault: true,
  });
  const updatedAddress = await addressService.update(customerUserId, addressId, {
    city: "Chattogram",
  });
  const deletedAddress = await addressService.delete(customerUserId, addressId);

  assert.equal(createdAddress.id, addressId);
  assert.equal(updatedAddress.id, addressId);
  assert.deepEqual(deletedAddress, { id: addressId });

  assert.deepEqual(
    audit.entries.map((entry) => entry.action),
    [
      "INVOICE_CREATED",
      "INVOICE_FINALIZED",
      "INVOICE_CANCELLED",
      "PAYMENT_SUCCEEDED",
      "REVIEW_SUBMITTED",
      "REVIEW_MODERATED",
    ],
  );
  assert.equal(audit.entries[3].actorId, null);
  assert.equal(audit.entries[3].metadata.providerSessionId, undefined);
  assert.equal(audit.entries[3].metadata.invoiceStatus, "PAID");
  assert.equal(audit.entries[4].metadata.comment, undefined);
  assert.equal(audit.entries[5].metadata.isPublished, true);

  // Verify successful address audit metadata omits street/PII.
  const okAddressAudit = createAuditCapture();
  addressPrisma.auditLog = okAddressAudit.auditLog;
  await addressService.create(customerUserId, {
    line1: "99 Secret Lane",
    city: "Dhaka",
    countryCode: "BD",
    isDefault: false,
  });
  await addressService.update(customerUserId, addressId, { line1: "100 Secret Lane" });
  await addressService.delete(customerUserId, addressId);
  assert.deepEqual(
    okAddressAudit.entries.map((entry) => entry.action),
    ["ADDRESS_CREATED", "ADDRESS_UPDATED", "ADDRESS_DELETED"],
  );
  assert.equal(okAddressAudit.entries[0].metadata.line1, undefined);
  assert.deepEqual(okAddressAudit.entries[1].metadata.updatedFields, ["line1"]);
  assert.deepEqual(okAddressAudit.entries[2].metadata, { softDeleted: true });
});
