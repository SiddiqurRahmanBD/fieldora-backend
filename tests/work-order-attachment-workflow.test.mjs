import assert from "node:assert/strict";
import { test } from "node:test";
import { Prisma } from "@prisma/client";
import {
  createAppointmentSchema,
  createAssignmentSchema,
} from "../dist/modules/scheduling/scheduling.schemas.js";
import { createSchedulingService } from "../dist/modules/scheduling/scheduling.service.js";
import { createServiceRequestSchema } from "../dist/modules/service-requests/service-request.schemas.js";
import { createServiceRequestService } from "../dist/modules/service-requests/service-request.service.js";
import { createAttachmentService } from "../dist/modules/work-execution/attachment.service.js";
import { AppError } from "../dist/shared/errors/app-error.js";

const customerUserId = "e2615649-1d38-430a-aa45-eaaf59131d1c";
const otherCustomerUserId = "f5cc6000-73d2-4521-8957-aa75253701e6";
const adminUserId = "a670d205-1e48-4b14-a091-f009a0d1b060";
const technicianUserId = "78db9d3b-d6a3-4b94-bd0c-38ef43280feb";
const unassignedTechnicianUserId = "4a5a2af6-c1f2-4c7b-9fc4-a970559f1803";
const customerProfileId = "e210e3c6-e0c7-41fc-9c7d-b0369227e232";
const otherCustomerProfileId = "6e343650-8d89-40a3-9c70-07420b2c7ca2";
const technicianProfileId = "5b58f2e3-4fd9-411d-951d-1c7651902350";
const unassignedTechnicianProfileId = "a39d6a7d-8ba1-4832-a8d5-e259d2a099a3";
const serviceId = "7b992400-5c57-4c8c-a28f-4d055dbb5cbf";
const addressId = "fbd9ec3f-2939-4d1b-8659-8257ce2a669c";
const serviceRequestId = "90f62474-da1d-4c50-988b-39f0df9f11cd";
const workOrderId = "c16a90ce-a0a0-40e2-9fbd-36769281ac72";
const assignmentId = "afc6eae5-ef95-4861-8eeb-e56e89f7ea9f";
const reassignedAssignmentId = "fc946630-9923-4c76-8cd9-59880baeb2cb";
const appointmentId = "ce7e4823-9363-44c0-b675-b64ddb34df63";
const reassignedAppointmentId = "5e3a3b82-50d5-4b20-bcae-4d37408100cb";
const reassignedAttachmentId = "df80c640-82bb-4b9c-8c30-a4e8c77182ac";

const technicianAvailability = Array.from({ length: 7 }, (_, dayOfWeek) => ({
  dayOfWeek,
  startMinute: 0,
  endMinute: 1440,
  timezone: "UTC",
}));

function statusMatches(actual, filter) {
  if (filter === undefined) return true;
  if (typeof filter === "string") return actual === filter;
  if (filter.in) return filter.in.includes(actual);
  return true;
}

function createWorkflowHarness() {
  const state = {
    customers: new Map([
      [customerUserId, { id: customerProfileId, userId: customerUserId }],
      [otherCustomerUserId, { id: otherCustomerProfileId, userId: otherCustomerUserId }],
    ]),
    service: {
      id: serviceId,
      name: "Plumbing Repair",
      slug: "plumbing-repair",
      basePrice: new Prisma.Decimal("120.35"),
      currency: "USD",
    },
    address: {
      id: addressId,
      customerId: customerProfileId,
      deletedAt: null,
      label: "Home",
      line1: "10 Example Road",
      line2: null,
      city: "Dhaka",
      region: null,
      postalCode: null,
      countryCode: "BD",
      latitude: new Prisma.Decimal("23.8103"),
      longitude: new Prisma.Decimal("90.4125"),
    },
    serviceRequest: null,
    requestHistory: [],
    workOrder: null,
    workOrderHistory: [],
    technicians: new Map([
      [
        technicianUserId,
        { id: technicianProfileId, isAvailable: true, availability: technicianAvailability },
      ],
      [
        unassignedTechnicianUserId,
        {
          id: unassignedTechnicianProfileId,
          isAvailable: true,
          availability: technicianAvailability,
        },
      ],
    ]),
    assignments: [],
    appointments: [],
    attachments: [],
    transactions: [],
  };
  const storage = {
    assets: new Map(),
    uploadCalls: [],
    removeCalls: [],
    async upload(buffer, publicId, folder) {
      const storedPublicId = `${folder}/${publicId}`;
      this.uploadCalls.push({ buffer, publicId, folder, storedPublicId });
      this.assets.set(storedPublicId, { format: "png" });
      return { publicId: storedPublicId, format: "png" };
    },
    async remove(publicId) {
      this.removeCalls.push(publicId);
      this.assets.delete(publicId);
    },
    privateDownloadUrl(publicId, format, expiresAt) {
      return `https://storage.example.test/${encodeURIComponent(publicId)}.${format}?expires=${expiresAt}`;
    },
  };

  const prisma = {
    customerProfile: {
      async findUnique({ where }) {
        return state.customers.get(where.userId) ?? null;
      },
    },
    service: {
      async findFirst({ where }) {
        return where.id === state.service.id && where.isActive && where.deletedAt === null
          ? state.service
          : null;
      },
    },
    address: {
      async findFirst({ where }) {
        return where.id === state.address.id &&
          where.customerId === state.address.customerId &&
          where.deletedAt === null
          ? state.address
          : null;
      },
    },
    serviceRequest: {
      async create({ data }) {
        state.serviceRequest = {
          id: serviceRequestId,
          ...data,
          status: "REQUESTED",
          deletedAt: null,
          createdAt: new Date("2030-12-24T00:00:00.000Z"),
          updatedAt: new Date("2030-12-24T00:00:00.000Z"),
          service: state.service,
          statusHistory: state.requestHistory,
        };
        return { id: serviceRequestId };
      },
      async findUnique({ where }) {
        return where.id === state.serviceRequest?.id ? state.serviceRequest : null;
      },
      async findFirst({ where }) {
        if (!state.serviceRequest || where.id !== state.serviceRequest.id) return null;
        if (where.customerId && where.customerId !== state.serviceRequest.customerId) return null;
        return state.serviceRequest;
      },
      async updateMany({ where, data }) {
        if (!state.serviceRequest || where.id !== state.serviceRequest.id) return { count: 0 };
        if (where.status && where.status !== state.serviceRequest.status) return { count: 0 };
        Object.assign(state.serviceRequest, data);
        return { count: 1 };
      },
    },
    serviceRequestStatusHistory: {
      async create({ data }) {
        const history = { id: `request-history-${state.requestHistory.length + 1}`, ...data };
        state.requestHistory.push(history);
        return history;
      },
    },
    workOrder: {
      async create({ data }) {
        state.workOrder = {
          id: workOrderId,
          ...data,
          deletedAt: null,
          createdAt: new Date("2030-12-24T00:00:00.000Z"),
          assignments: [],
        };
        return state.workOrder;
      },
      async findFirst({ where }) {
        const order = state.workOrder;
        if (
          !order ||
          where.id !== order.id ||
          (where.deletedAt === null && order.deletedAt !== null)
        ) {
          return null;
        }
        if (where.customerId && where.customerId !== order.customerId) return null;
        if (where.status?.in && !where.status.in.includes(order.status)) return null;
        if (where.assignments?.some) {
          const required = where.assignments.some;
          const matchingAssignments = state.assignments.filter(
            (assignment) =>
              assignment.workOrderId === order.id &&
              assignment.technicianProfileId === required.technicianProfileId &&
              assignment.status === required.status,
          );
          if (matchingAssignments.length === 0) return null;
          return { ...order, assignments: matchingAssignments };
        }
        return order;
      },
      async updateMany({ where, data }) {
        const order = state.workOrder;
        if (!order || where.id !== order.id || (where.status && where.status !== order.status)) {
          return { count: 0 };
        }
        Object.assign(order, data);
        return { count: 1 };
      },
    },
    workOrderStatusHistory: {
      async create({ data }) {
        const history = { id: `work-order-history-${state.workOrderHistory.length + 1}`, ...data };
        state.workOrderHistory.push(history);
        return history;
      },
    },
    technicianProfile: {
      async findFirst({ where }) {
        if (where.userId) return state.technicians.get(where.userId) ?? null;
        if (where.id) {
          return [...state.technicians.values()].find((profile) => profile.id === where.id) ?? null;
        }
        return null;
      },
    },
    assignment: {
      async findFirst({ where }) {
        const assignment = state.assignments.find(
          (item) =>
            (!where.id || item.id === where.id) &&
            (!where.workOrderId || item.workOrderId === where.workOrderId) &&
            (!where.technicianProfileId ||
              item.technicianProfileId === where.technicianProfileId) &&
            statusMatches(item.status, where.status),
        );
        if (!assignment) return null;
        return where.id && state.workOrder
          ? { ...assignment, ...(state.workOrder ? { workOrder: state.workOrder } : {}) }
          : assignment;
      },
      async create({ data }) {
        const assignment = {
          id: state.assignments.length === 0 ? assignmentId : reassignedAssignmentId,
          ...data,
          assignedAt: new Date("2030-12-24T01:00:00.000Z"),
        };
        state.assignments.push(assignment);
        return assignment;
      },
      async updateMany({ where, data }) {
        const assignment = state.assignments.find(
          (item) =>
            (!where.id || item.id === where.id) &&
            (!where.workOrderId || item.workOrderId === where.workOrderId) &&
            (!where.technicianProfileId ||
              item.technicianProfileId === where.technicianProfileId) &&
            statusMatches(item.status, where.status),
        );
        if (!assignment) return { count: 0 };
        Object.assign(assignment, data);
        return { count: 1 };
      },
      async findUnique({ where }) {
        return state.assignments.find((item) => item.id === where.id) ?? null;
      },
    },
    appointment: {
      async findFirst({ where }) {
        return (
          state.appointments.find((appointment) => {
            if (where.workOrderId && appointment.workOrderId !== where.workOrderId) return false;
            if (where.assignmentId && appointment.assignmentId !== where.assignmentId) return false;
            if (
              where.technicianProfileId &&
              appointment.technicianProfileId !== where.technicianProfileId
            ) {
              return false;
            }
            if (!statusMatches(appointment.status, where.status)) return false;
            if (where.startsAt?.lt && !(appointment.startsAt < where.startsAt.lt)) return false;
            if (where.endsAt?.gt && !(appointment.endsAt > where.endsAt.gt)) return false;
            return true;
          }) ?? null
        );
      },
      async create({ data }) {
        const appointment = {
          id: state.appointments.length === 0 ? appointmentId : reassignedAppointmentId,
          ...data,
          createdAt: new Date("2030-12-24T02:00:00.000Z"),
        };
        state.appointments.push(appointment);
        return appointment;
      },
      async findMany({ where }) {
        return state.appointments.filter(
          (appointment) =>
            appointment.assignmentId === where.assignmentId &&
            statusMatches(appointment.status, where.status),
        );
      },
      async updateMany({ where, data }) {
        const matching = state.appointments.filter(
          (appointment) =>
            (!where.workOrderId || appointment.workOrderId === where.workOrderId) &&
            (!where.id ||
              (typeof where.id === "string"
                ? appointment.id === where.id
                : where.id.in.includes(appointment.id))) &&
            statusMatches(appointment.status, where.status),
        );
        for (const appointment of matching) Object.assign(appointment, data);
        return { count: matching.length };
      },
    },
    workOrderAttachment: {
      async create({ data }) {
        const attachment = {
          id:
            state.attachments.length === 0
              ? "82649613-43d8-49df-b2f7-f65811f764ac"
              : reassignedAttachmentId,
          ...data,
          createdAt: new Date("2030-12-24T03:00:00.000Z"),
        };
        state.attachments.push(attachment);
        return attachment;
      },
      async findMany({ where }) {
        return state.attachments.filter((item) => item.workOrderId === where.workOrderId);
      },
      async findFirst({ where }) {
        return (
          state.attachments.find(
            (item) =>
              item.id === where.id &&
              item.workOrderId === where.workOrderId &&
              (!where.uploadedById || item.uploadedById === where.uploadedById),
          ) ?? null
        );
      },
      async delete({ where }) {
        const index = state.attachments.findIndex((item) => item.id === where.id);
        if (index < 0) throw new Error("Attachment not found in fake Prisma state.");
        return state.attachments.splice(index, 1)[0];
      },
    },
    async $transaction(operation, options) {
      state.transactions.push(options?.isolationLevel ?? "default");
      const snapshot = {
        serviceRequest: state.serviceRequest ? { ...state.serviceRequest } : null,
        requestHistory: state.requestHistory.map((item) => ({ ...item })),
        workOrder: state.workOrder ? { ...state.workOrder } : null,
        workOrderHistory: state.workOrderHistory.map((item) => ({ ...item })),
        assignments: state.assignments.map((item) => ({ ...item })),
        appointments: state.appointments.map((item) => ({ ...item })),
        attachments: state.attachments.map((item) => ({ ...item })),
      };
      try {
        return await operation(prisma);
      } catch (error) {
        state.serviceRequest = snapshot.serviceRequest;
        state.requestHistory = snapshot.requestHistory;
        state.workOrder = snapshot.workOrder;
        state.workOrderHistory = snapshot.workOrderHistory;
        state.assignments = snapshot.assignments;
        state.appointments = snapshot.appointments;
        state.attachments = snapshot.attachments;
        throw error;
      }
    },
  };

  const serviceRequestService = createServiceRequestService({ getPrismaClient: () => prisma });
  const schedulingService = createSchedulingService({ getPrismaClient: () => prisma });
  const attachmentService = createAttachmentService({
    getPrismaClient: () => prisma,
    storage,
    now: () => Date.parse("2030-12-24T03:05:00.000Z"),
  });
  return { state, storage, serviceRequestService, schedulingService, attachmentService };
}

test("composes the Work Order and attachment lifecycle through shared mocked Prisma state", async () => {
  const harness = createWorkflowHarness();
  const requestInput = createServiceRequestSchema.parse({
    serviceId,
    addressId,
    description: "Kitchen sink leak",
    requestedFor: "2030-12-25T10:00:00+00:00",
  });

  const createdRequest = await harness.serviceRequestService.create(customerUserId, requestInput);
  assert.equal(createdRequest.id, serviceRequestId);
  assert.equal(harness.state.serviceRequest.status, "REQUESTED");
  assert.equal(harness.state.serviceRequest.customerId, customerProfileId);
  assert.equal(harness.state.serviceRequest.serviceId, serviceId);
  assert.equal(harness.state.serviceRequest.addressId, addressId);
  assert.equal(harness.state.serviceRequest.servicePriceSnapshot.toString(), "120.35");
  assert.equal(harness.state.serviceRequest.currencySnapshot, "USD");

  const approvedWorkOrder = await harness.serviceRequestService.approve(
    createdRequest.id,
    adminUserId,
  );
  assert.equal(approvedWorkOrder.id, workOrderId);
  assert.equal(approvedWorkOrder.serviceRequestId, createdRequest.id);
  assert.equal(approvedWorkOrder.customerId, customerProfileId);
  assert.equal(approvedWorkOrder.status, "APPROVED");
  assert.equal(harness.state.serviceRequest.status, "APPROVED");

  const assignmentInput = createAssignmentSchema.parse({ technicianProfileId });
  const assignment = await harness.schedulingService.createAssignment(
    approvedWorkOrder.id,
    adminUserId,
    assignmentInput,
  );
  assert.equal(assignment.id, assignmentId);
  assert.equal(assignment.workOrderId, approvedWorkOrder.id);
  assert.equal(assignment.technicianProfileId, technicianProfileId);
  assert.equal(assignment.status, "PENDING");

  const png = Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]);
  const uploadInput = {
    buffer: png,
    originalname: "inspection.png",
    mimetype: "image/png",
    size: png.length,
  };

  await assert.rejects(
    harness.attachmentService.upload(technicianUserId, approvedWorkOrder.id, uploadInput),
    (error) => error instanceof AppError && error.statusCode === 404,
    "a pending assignment must not grant upload access",
  );
  assert.equal(harness.storage.uploadCalls.length, 0);

  await assert.rejects(
    harness.attachmentService.upload(unassignedTechnicianUserId, approvedWorkOrder.id, uploadInput),
    (error) => error instanceof AppError && error.statusCode === 404,
    "a technician without an assignment must not upload",
  );
  assert.equal(harness.storage.uploadCalls.length, 0);

  const acceptedAssignment = await harness.schedulingService.respondToAssignment(
    technicianUserId,
    assignment.id,
    true,
  );
  assert.equal(acceptedAssignment.id, assignment.id);
  assert.equal(acceptedAssignment.status, "ACCEPTED");
  assert.equal(harness.state.assignments[0].status, "ACCEPTED");

  await assert.rejects(
    harness.attachmentService.upload(technicianUserId, approvedWorkOrder.id, uploadInput),
    (error) => error instanceof AppError && error.statusCode === 404,
    "an accepted assignment without an active appointment must not grant upload access",
  );
  assert.equal(harness.storage.uploadCalls.length, 0);

  const appointmentInput = createAppointmentSchema.parse({
    assignmentId: acceptedAssignment.id,
    startsAt: "2030-12-25T10:00:00Z",
    endsAt: "2030-12-25T11:00:00Z",
    notes: "Customer requested a morning appointment",
  });
  const appointment = await harness.schedulingService.createAppointment(
    approvedWorkOrder.id,
    adminUserId,
    appointmentInput,
  );
  assert.equal(appointment.id, appointmentId);
  assert.equal(appointment.workOrderId, approvedWorkOrder.id);
  assert.equal(appointment.assignmentId, acceptedAssignment.id);
  assert.equal(appointment.technicianProfileId, technicianProfileId);
  assert.equal(appointment.status, "SCHEDULED");
  assert.equal(harness.state.workOrder.status, "SCHEDULED");

  const uploadedAttachment = await harness.attachmentService.upload(
    technicianUserId,
    approvedWorkOrder.id,
    uploadInput,
  );
  assert.equal(uploadedAttachment.workOrderId, approvedWorkOrder.id);
  assert.equal(uploadedAttachment.uploadedById, technicianUserId);
  assert.equal(uploadedAttachment.contentType, "image/png");
  assert.equal(uploadedAttachment.fileName, "inspection.png");
  assert.equal(uploadedAttachment.sizeBytes, String(png.length));
  assert.equal(harness.storage.uploadCalls.length, 1);
  assert.equal(
    harness.storage.uploadCalls[0].folder,
    `fieldora/work-orders/${approvedWorkOrder.id}`,
  );
  const persistedAttachment = harness.state.attachments[0];
  assert.equal(persistedAttachment.id, uploadedAttachment.id);
  assert.equal(persistedAttachment.workOrderId, approvedWorkOrder.id);
  assert.equal(persistedAttachment.uploadedById, technicianUserId);
  assert.equal(harness.storage.assets.has(persistedAttachment.storageKey), true);

  const customerAttachments = await harness.attachmentService.listCustomer(
    customerUserId,
    approvedWorkOrder.id,
  );
  assert.equal(customerAttachments.length, 1);
  assert.equal(customerAttachments[0].id, uploadedAttachment.id);
  assert.equal(customerAttachments[0].uploadedById, technicianUserId);
  assert.equal("storageKey" in customerAttachments[0], false);
  assert.equal("deliveryUrl" in customerAttachments[0], false);

  await assert.rejects(
    harness.attachmentService.listCustomer(otherCustomerUserId, approvedWorkOrder.id),
    (error) => error instanceof AppError && error.statusCode === 404,
    "another customer must not access this Work Order's attachments",
  );

  const adminAttachments = await harness.attachmentService.listAdmin(approvedWorkOrder.id);
  assert.equal(adminAttachments.length, 1);
  assert.equal(adminAttachments[0].id, uploadedAttachment.id);
  assert.equal("storageKey" in adminAttachments[0], false);

  const reassigned = await harness.schedulingService.reassignAssignment(
    assignment.id,
    adminUserId,
    createAssignmentSchema.parse({ technicianProfileId: unassignedTechnicianProfileId }),
  );
  assert.equal(harness.state.assignments[0].status, "CANCELLED");
  assert.equal(harness.state.appointments[0].status, "CANCELLED");
  assert.equal(reassigned.id, reassignedAssignmentId);
  assert.equal(reassigned.workOrderId, approvedWorkOrder.id);
  assert.equal(reassigned.status, "PENDING");

  const reassignedAcceptance = await harness.schedulingService.respondToAssignment(
    unassignedTechnicianUserId,
    reassigned.id,
    true,
  );
  assert.equal(reassignedAcceptance.status, "ACCEPTED");
  const reassignedAppointment = await harness.schedulingService.createAppointment(
    approvedWorkOrder.id,
    adminUserId,
    createAppointmentSchema.parse({
      assignmentId: reassigned.id,
      startsAt: "2030-12-25T12:00:00Z",
      endsAt: "2030-12-25T13:00:00Z",
    }),
  );
  assert.equal(reassignedAppointment.assignmentId, reassigned.id);
  assert.equal(reassignedAppointment.technicianProfileId, unassignedTechnicianProfileId);

  await assert.rejects(
    harness.attachmentService.deleteTechnician(
      unassignedTechnicianUserId,
      approvedWorkOrder.id,
      uploadedAttachment.id,
    ),
    (error) => error instanceof AppError && error.statusCode === 404,
    "another technician must not delete the attachment",
  );
  assert.equal(harness.storage.removeCalls.length, 0);
  assert.equal(
    harness.state.attachments.some((item) => item.id === uploadedAttachment.id),
    true,
  );

  const reassignedTechAttachment = await harness.attachmentService.upload(
    unassignedTechnicianUserId,
    approvedWorkOrder.id,
    uploadInput,
  );
  const reassignedPersistedAttachment = harness.state.attachments.find(
    (item) => item.id === reassignedTechAttachment.id,
  );
  assert.equal(reassignedPersistedAttachment.uploadedById, unassignedTechnicianUserId);

  const deletion = await harness.attachmentService.deleteTechnician(
    unassignedTechnicianUserId,
    approvedWorkOrder.id,
    reassignedTechAttachment.id,
  );
  assert.deepEqual(deletion, { id: reassignedTechAttachment.id, deleted: true });
  assert.deepEqual(harness.storage.removeCalls, [reassignedPersistedAttachment.storageKey]);
  assert.equal(
    harness.state.attachments.some((item) => item.id === reassignedTechAttachment.id),
    false,
  );
  assert.equal(harness.storage.assets.has(reassignedPersistedAttachment.storageKey), false);
  assert.equal(
    harness.state.attachments.some((item) => item.id === uploadedAttachment.id),
    true,
  );
  assert.equal(harness.storage.assets.has(persistedAttachment.storageKey), true);
  assert.ok(harness.state.transactions.includes(Prisma.TransactionIsolationLevel.Serializable));
});
