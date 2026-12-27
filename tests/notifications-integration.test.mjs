import assert from "node:assert/strict";
import { test } from "node:test";
import { Prisma } from "@prisma/client";
import { createInvoiceService } from "../dist/modules/invoices/invoice.service.js";
import { createPaymentService } from "../dist/modules/payments/payment.service.js";
import { createReviewService } from "../dist/modules/reviews/review.service.js";
import { createSchedulingService } from "../dist/modules/scheduling/scheduling.service.js";
import { createServiceRequestService } from "../dist/modules/service-requests/service-request.service.js";
import { createWorkExecutionService } from "../dist/modules/work-execution/work-execution.service.js";

const adminId = "a5be1055-e760-4074-8d52-ea66bc57e701";
const customerUserId = "b604f2ef-4f82-4e68-86a2-961e99dcf102";
const customerProfileId = "c715f3f0-5a93-4f79-97b3-072f00edf103";
const techUserId = "d826f4f1-6b04-4f80-a8c4-183f00edf104";
const techProfileId = "e937f5f2-7c15-4f91-b9d5-294f00edf105";
const otherTechUserId = "f048f6f3-8d26-4fa2-cae6-305f00edf106";
const otherTechProfileId = "0159a704-9e37-40b3-dbf7-416a00edf107";
const requestId = "11111111-1111-4111-8111-111111111111";
const workOrderId = "22222222-2222-4222-8222-222222222222";
const assignmentId = "33333333-3333-4333-8333-333333333333";
const newAssignmentId = "33333333-3333-4333-8333-333333333334";
const appointmentId = "44444444-4444-4444-8444-444444444444";
const newAppointmentId = "44444444-4444-4444-8444-444444444445";
const invoiceId = "55555555-5555-4555-8555-555555555555";
const paymentId = "66666666-6666-4666-8666-666666666666";
const reviewId = "77777777-7777-4777-8777-777777777777";
const reportId = "99999999-9999-4999-8999-999999999999";

function createNotificationCapture(options = {}) {
  const entries = [];
  const notification = {
    async findFirst(args) {
      if (options.fail) throw new Error("notifications unavailable");
      return (
        entries.find(
          (entry) =>
            entry.userId === args.where.userId &&
            entry.type === args.where.type &&
            entry.data?.eventKey === args.where.data?.equals,
        ) ?? null
      );
    },
    async create(args) {
      if (options.fail) throw new Error("notifications unavailable");
      const created = { id: `notif-${entries.length + 1}`, ...args.data };
      entries.push(created);
      return created;
    },
  };
  return { entries, notification };
}

test("service request approve/reject notify customer and survive notification failures", async () => {
  const capture = createNotificationCapture();
  const status = { value: "REQUESTED" };
  const prisma = {
    notification: capture.notification,
    customerProfile: {
      async findUnique() {
        return { userId: customerUserId };
      },
    },
    serviceRequest: {
      async findFirst() {
        return {
          id: requestId,
          customerId: customerProfileId,
          serviceId: "svc-1",
          addressId: "addr-1",
          serviceNameSnapshot: "Repair",
          servicePriceSnapshot: new Prisma.Decimal("100.00"),
          currencySnapshot: "USD",
          addressSnapshot: { line1: "Private St" },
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
        return {
          id: requestId,
          status: status.value,
          customer: { user: { id: customerUserId } },
        };
      },
    },
    workOrder: {
      async create() {
        return {
          id: workOrderId,
          workOrderNumber: "WO-100",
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
  await service.approve(requestId, adminId);
  assert.equal(capture.entries.length, 1);
  assert.equal(capture.entries[0].userId, customerUserId);
  assert.equal(capture.entries[0].type, "REQUEST");
  assert.equal(capture.entries[0].data.eventKey, `SERVICE_REQUEST_APPROVED:${requestId}`);

  // Failed repeat approval emits nothing new.
  await assert.rejects(() => service.approve(requestId, adminId));
  assert.equal(capture.entries.length, 1);

  // Notification store outage must not break rejection.
  status.value = "REQUESTED";
  prisma.notification = createNotificationCapture({ fail: true }).notification;
  const rejected = await service.reject(requestId, adminId, { reason: "No slots" });
  assert.equal(rejected.status, "REJECTED");

  // Working notification store captures rejection event.
  status.value = "REQUESTED";
  prisma.notification = capture.notification;
  await service.reject(requestId, adminId, { reason: "No slots" });
  assert.equal(capture.entries.length, 2);
  assert.equal(capture.entries[1].data.eventKey, `SERVICE_REQUEST_REJECTED:${requestId}`);
});

test("scheduling notifies technicians and customer on assign, reassign, schedule, reschedule, and cancel", async () => {
  const capture = createNotificationCapture();
  const startsAt = new Date("2026-12-29T09:00:00.000Z");
  const endsAt = new Date("2026-12-29T10:00:00.000Z");
  const laterStart = new Date("2026-12-29T11:00:00.000Z");
  const laterEnd = new Date("2026-12-29T12:00:00.000Z");
  let workOrderStatus = "APPROVED";

  const prisma = {
    notification: capture.notification,
    customerProfile: {
      async findUnique() {
        return { userId: customerUserId };
      },
    },
    technicianProfile: {
      async findFirst() {
        return {
          id: techProfileId,
          isAvailable: true,
          availability: [{ dayOfWeek: 2, startMinute: 0, endMinute: 1440, timezone: "UTC" }],
        };
      },
      async findUnique(args) {
        return {
          userId: args.where.id === otherTechProfileId ? otherTechUserId : techUserId,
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
          customerId: customerProfileId,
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
        const isOther = args.data.technicianProfileId === otherTechProfileId;
        return {
          id: isOther ? newAssignmentId : assignmentId,
          workOrderId,
          technicianProfileId: args.data.technicianProfileId,
          status: "PENDING",
          technician: { user: { id: isOther ? otherTechUserId : techUserId } },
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
  await service.createAssignment(workOrderId, adminId, { technicianProfileId: techProfileId });
  await service.createAppointment(workOrderId, adminId, { assignmentId, startsAt, endsAt });
  await service.rescheduleAppointment(appointmentId, adminId, {
    startsAt: laterStart,
    endsAt: laterEnd,
  });
  await service.reassignAssignment(assignmentId, adminId, {
    technicianProfileId: otherTechProfileId,
  });
  await service.cancelWorkOrder(workOrderId, adminId, { note: "Customer request" });

  const keys = capture.entries.map((entry) => entry.data.eventKey);
  assert.ok(keys.includes(`ASSIGNMENT_CREATED:${assignmentId}`));
  assert.ok(keys.includes(`APPOINTMENT_CREATED:${appointmentId}`));
  assert.ok(keys.includes(`APPOINTMENT_RESCHEDULED:${newAppointmentId}`));
  assert.ok(keys.includes(`ASSIGNMENT_CREATED:${newAssignmentId}`));
  assert.ok(keys.includes(`ASSIGNMENT_REASSIGNED_AWAY:${assignmentId}`));
  assert.ok(keys.includes(`APPOINTMENT_CANCELLED:${appointmentId}`));
  assert.ok(keys.includes(`WORK_ORDER_CANCELLED:${workOrderId}`));
});

test("work completion, invoices, Stripe payments, and review moderation emit deduplicated notifications", async () => {
  const capture = createNotificationCapture();

  // Work completion
  let woStatus = "IN_PROGRESS";
  const workPrisma = {
    notification: capture.notification,
    customerProfile: {
      async findUnique() {
        return { userId: customerUserId };
      },
    },
    technicianProfile: {
      async findFirst() {
        return { id: techProfileId };
      },
    },
    workOrder: {
      async findFirst() {
        return {
          id: workOrderId,
          status: woStatus,
          assignments: [
            { id: assignmentId, technicianProfileId: techProfileId, status: "ACCEPTED" },
          ],
          appointments: [
            {
              id: appointmentId,
              assignmentId,
              technicianProfileId: techProfileId,
              status: "IN_PROGRESS",
            },
          ],
          statusHistory: [],
        };
      },
      async findUnique() {
        return { customerId: customerProfileId };
      },
      async updateMany(args) {
        woStatus = args.data.status;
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
        return { id: appointmentId, status: "IN_PROGRESS" };
      },
      async updateMany() {
        return { count: 1 };
      },
    },
    serviceReport: {
      async findFirst() {
        return { id: reportId };
      },
    },
    workOrderStatusHistory: {
      async create() {
        return { id: "h-1" };
      },
    },
    $transaction: async (callback) => callback(workPrisma),
  };
  await createWorkExecutionService({ getPrismaClient: () => workPrisma }).complete(
    techUserId,
    workOrderId,
  );

  // Invoice generate + finalize
  const invoiceRecord = {
    id: invoiceId,
    workOrderId,
    customerProfileId,
    invoiceNumber: "INV-2026-1",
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
    notification: capture.notification,
    customerProfile: {
      async findUnique() {
        return { id: customerProfileId, userId: customerUserId };
      },
    },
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
        return invoiceRecord;
      },
      async updateMany(args) {
        invoiceRecord.status = args.data.status;
        return { count: 1 };
      },
      async findUnique() {
        return invoiceRecord;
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
    $transaction: async (callback) => callback(invoicePrisma),
  };
  const invService = createInvoiceService({ getPrismaClient: () => invoicePrisma });
  await invService.generate(workOrderId, {
    tax: "0.00",
    discountAmount: "0.00",
    additionalLines: [],
  });
  await invService.finalize(invoiceId);

  // Payment succeeded + failed
  const makePaymentPrisma = (statusValue) => {
    const payment = {
      id: statusValue === "SUCCEEDED" ? paymentId : "66666666-6666-4666-8666-666666666667",
      invoiceId,
      customerProfileId,
      provider: "STRIPE",
      status: "PROCESSING",
      amount: new Prisma.Decimal("100.00"),
      currency: "USD",
      providerSessionId: statusValue === "SUCCEEDED" ? "cs_ok" : "cs_fail",
      providerPaymentId: statusValue === "SUCCEEDED" ? "pi_ok" : "pi_fail",
    };
    const prisma = {
      notification: capture.notification,
      customerProfile: {
        async findUnique() {
          return { userId: customerUserId };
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
          return payment;
        },
        async updateMany(args) {
          payment.status = args.data.status;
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
      $transaction: async (callback) => callback(prisma),
    };
    return { prisma, payment };
  };

  const okPay = makePaymentPrisma("SUCCEEDED");
  await createPaymentService({
    getPrismaClient: () => okPay.prisma,
    getStripeClient: () => ({}),
    getConfiguration: () => ({
      secretKey: undefined,
      webhookSecret: undefined,
      successUrl: undefined,
      cancelUrl: undefined,
    }),
  }).processWebhookEvent({
    id: "evt_ok",
    type: "checkout.session.completed",
    created: 1700000000,
    data: {
      object: {
        id: "cs_ok",
        mode: "payment",
        payment_status: "paid",
        payment_intent: "pi_ok",
        currency: "usd",
        amount_total: 10000,
        metadata: { paymentId: okPay.payment.id, invoiceId },
      },
    },
  });

  const failPay = makePaymentPrisma("FAILED");
  await createPaymentService({
    getPrismaClient: () => failPay.prisma,
    getStripeClient: () => ({}),
    getConfiguration: () => ({
      secretKey: undefined,
      webhookSecret: undefined,
      successUrl: undefined,
      cancelUrl: undefined,
    }),
  }).processWebhookEvent({
    id: "evt_fail",
    type: "checkout.session.async_payment_failed",
    created: 1700000001,
    data: {
      object: {
        id: "cs_fail",
        mode: "payment",
        payment_status: "unpaid",
        payment_intent: "pi_fail",
        currency: "usd",
        amount_total: 10000,
        metadata: { paymentId: failPay.payment.id, invoiceId },
      },
    },
  });

  // Review moderation
  const reviewPrisma = {
    notification: capture.notification,
    customerProfile: {
      async findUnique() {
        return { userId: customerUserId };
      },
    },
    workOrder: {
      async findFirst() {
        return { id: workOrderId, status: "COMPLETED" };
      },
    },
    review: {
      async update(args) {
        return {
          id: reviewId,
          workOrderId,
          customerId: customerProfileId,
          rating: 5,
          comment: "Hidden",
          isPublished: args.data.isPublished,
          createdAt: new Date(),
          updatedAt: new Date(),
        };
      },
    },
    $transaction: async (callback) => callback(reviewPrisma),
  };
  await createReviewService({ getPrismaClient: () => reviewPrisma }).setPublished(reviewId, true);

  assert.deepEqual(
    capture.entries.map((entry) => entry.data.eventKey),
    [
      `WORK_ORDER_COMPLETED:${workOrderId}`,
      `INVOICE_CREATED:${invoiceId}`,
      `INVOICE_FINALIZED:${invoiceId}`,
      `PAYMENT_SUCCEEDED:${paymentId}`,
      "PAYMENT_FAILED:66666666-6666-4666-8666-666666666667",
      `REVIEW_MODERATED:${reviewId}:published`,
    ],
  );
  assert.ok(capture.entries.every((entry) => entry.userId === customerUserId));
});
