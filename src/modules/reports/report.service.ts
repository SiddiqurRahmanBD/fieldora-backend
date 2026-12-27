import { Prisma, type PrismaClient } from "@prisma/client";
import { getPrismaClient } from "../../lib/prisma.js";
import { AppError } from "../../shared/errors/app-error.js";
import type {
  CustomerAnalyticsQuery,
  DateRangeQuery,
  OperationalReportQuery,
  PaginatedDateRangeQuery,
  ReportGroupBy,
  RevenueReportQuery,
} from "./report.schemas.js";

type ReportPrisma = Pick<
  PrismaClient,
  | "customerProfile"
  | "technicianProfile"
  | "service"
  | "serviceRequest"
  | "workOrder"
  | "assignment"
  | "appointment"
  | "invoice"
  | "payment"
  | "review"
>;

export interface ReportServiceDependencies {
  getPrismaClient: () => ReportPrisma;
}

export interface CurrencyTotal {
  currency: string;
  amount: string;
  paymentCount: number;
}

function createdAtFilter(range: {
  startDate?: string | undefined;
  endDate?: string | undefined;
}): Prisma.DateTimeFilter | undefined {
  if (range.startDate === undefined && range.endDate === undefined) {
    return undefined;
  }
  return {
    ...(range.startDate === undefined ? {} : { gte: new Date(range.startDate) }),
    ...(range.endDate === undefined ? {} : { lte: new Date(range.endDate) }),
  };
}

function formatPeriodBucket(date: Date, groupBy: ReportGroupBy): string {
  const year = date.getUTCFullYear();
  const month = String(date.getUTCMonth() + 1).padStart(2, "0");
  const day = String(date.getUTCDate()).padStart(2, "0");
  switch (groupBy) {
    case "year":
      return `${year}`;
    case "month":
      return `${year}-${month}`;
    case "day":
      return `${year}-${month}-${day}`;
    case "week": {
      const utcDate = new Date(Date.UTC(year, date.getUTCMonth(), date.getUTCDate()));
      const weekday = utcDate.getUTCDay() || 7;
      utcDate.setUTCDate(utcDate.getUTCDate() - weekday + 1);
      const wy = utcDate.getUTCFullYear();
      const wm = String(utcDate.getUTCMonth() + 1).padStart(2, "0");
      const wd = String(utcDate.getUTCDate()).padStart(2, "0");
      return `${wy}-${wm}-${wd}`;
    }
  }
}

function decimalToString(value: Prisma.Decimal | number | string | null | undefined): string {
  if (value === null || value === undefined) return "0.00";
  return new Prisma.Decimal(value).toFixed(2);
}

function countMap<T extends string>(
  rows: readonly { count: number; key: T }[],
): Record<string, number> {
  const result: Record<string, number> = {};
  for (const row of rows) {
    result[row.key] = row.count;
  }
  return result;
}

function sortByCount<T>(
  items: T[],
  getCount: (item: T) => number,
  getTie: (item: T) => string,
  sortOrder: "asc" | "desc",
): T[] {
  return [...items].sort((left, right) => {
    const diff = getCount(left) - getCount(right);
    if (diff !== 0) return sortOrder === "desc" ? -diff : diff;
    return getTie(left).localeCompare(getTie(right));
  });
}

function paginate<T>(items: T[], page: number, pageSize: number) {
  const totalItems = items.length;
  const start = (page - 1) * pageSize;
  return {
    items: items.slice(start, start + pageSize),
    page,
    pageSize,
    totalItems,
  };
}

function profileNotFound(kind: "customer" | "technician"): AppError {
  return new AppError(
    `${kind === "customer" ? "Customer" : "Technician"} profile was not found.`,
    404,
    kind === "customer" ? "CUSTOMER_PROFILE_NOT_FOUND" : "TECHNICIAN_PROFILE_NOT_FOUND",
  );
}

export function createReportService(dependencies: ReportServiceDependencies) {
  return {
    async getAdminOverview(query: DateRangeQuery) {
      const prisma = dependencies.getPrismaClient();
      const createdFilter = createdAtFilter(query);
      const dateWhere = createdFilter ? { createdAt: createdFilter } : {};
      const paidFilter = createdFilter ? { paidAt: createdFilter } : {};

      const [
        totalCustomers,
        totalTechnicians,
        serviceRequestsByStatus,
        workOrdersByStatus,
        totalAppointments,
        invoicesByStatus,
        paymentsByStatus,
        revenueGroups,
      ] = await Promise.all([
        prisma.customerProfile.count({
          where: { user: { is: { role: "CUSTOMER", deletedAt: null } }, ...dateWhere },
        }),
        prisma.technicianProfile.count({
          where: { deletedAt: null, user: { is: { role: "TECHNICIAN", deletedAt: null } } },
        }),
        prisma.serviceRequest.groupBy({
          by: ["status"],
          where: { deletedAt: null, ...dateWhere },
          _count: { _all: true },
        }),
        prisma.workOrder.groupBy({
          by: ["status"],
          where: { deletedAt: null, ...dateWhere },
          _count: { _all: true },
        }),
        prisma.appointment.count({ where: dateWhere }),
        prisma.invoice.groupBy({
          by: ["status"],
          where: dateWhere,
          _count: { _all: true },
        }),
        prisma.payment.groupBy({
          by: ["status"],
          where: dateWhere,
          _count: { _all: true },
        }),
        prisma.payment.groupBy({
          by: ["currency"],
          where: {
            provider: "STRIPE",
            status: "SUCCEEDED",
            ...paidFilter,
          },
          _sum: { amount: true },
          _count: { _all: true },
        }),
      ]);

      const reqCounts = countMap(
        serviceRequestsByStatus.map((row) => ({ key: row.status, count: row._count._all })),
      );
      const woCounts = countMap(
        workOrdersByStatus.map((row) => ({ key: row.status, count: row._count._all })),
      );
      const invCounts = countMap(
        invoicesByStatus.map((row) => ({ key: row.status, count: row._count._all })),
      );
      const payCounts = countMap(
        paymentsByStatus.map((row) => ({ key: row.status, count: row._count._all })),
      );

      const totalServiceRequests = Object.values(reqCounts).reduce((sum, n) => sum + n, 0);
      const activeWorkOrders =
        (woCounts.APPROVED ?? 0) +
        (woCounts.SCHEDULED ?? 0) +
        (woCounts.IN_PROGRESS ?? 0) +
        (woCounts.ON_HOLD ?? 0);

      const revenueByCurrency: CurrencyTotal[] = revenueGroups
        .map((row) => ({
          currency: row.currency,
          amount: decimalToString(row._sum.amount),
          paymentCount: row._count._all,
        }))
        .sort((a, b) => a.currency.localeCompare(b.currency));

      return {
        totalCustomers,
        totalTechnicians,
        serviceRequests: {
          total: totalServiceRequests,
          pending: reqCounts.REQUESTED ?? 0,
          approved: reqCounts.APPROVED ?? 0,
          rejected: reqCounts.REJECTED ?? 0,
          cancelled: reqCounts.CANCELLED ?? 0,
        },
        workOrders: {
          total: Object.values(woCounts).reduce((sum, n) => sum + n, 0),
          active: activeWorkOrders,
          completed: woCounts.COMPLETED ?? 0,
          cancelled: woCounts.CANCELLED ?? 0,
        },
        totalAppointments,
        invoices: {
          total: Object.values(invCounts).reduce((sum, n) => sum + n, 0),
          pending: (invCounts.DRAFT ?? 0) + (invCounts.UNPAID ?? 0) + (invCounts.OVERDUE ?? 0),
          partiallyPaid: invCounts.PARTIALLY_PAID ?? 0,
          paid: invCounts.PAID ?? 0,
          cancelled: invCounts.CANCELLED ?? 0,
        },
        payments: {
          total: Object.values(payCounts).reduce((sum, n) => sum + n, 0),
          pending: (payCounts.PENDING ?? 0) + (payCounts.PROCESSING ?? 0),
          succeeded: payCounts.SUCCEEDED ?? 0,
          failed: payCounts.FAILED ?? 0,
          cancelled: payCounts.CANCELLED ?? 0,
          refunded: (payCounts.REFUNDED ?? 0) + (payCounts.PARTIALLY_REFUNDED ?? 0),
        },
        revenueByCurrency,
      };
    },

    async getRevenueAnalytics(query: RevenueReportQuery) {
      const prisma = dependencies.getPrismaClient();
      const paidFilter = createdAtFilter(query);
      const payments = await prisma.payment.findMany({
        where: {
          provider: "STRIPE",
          status: "SUCCEEDED",
          ...(query.currency === undefined ? {} : { currency: query.currency }),
          ...(paidFilter ? { paidAt: paidFilter } : {}),
        },
        select: {
          amount: true,
          currency: true,
          paidAt: true,
          createdAt: true,
        },
        orderBy: [{ paidAt: "asc" }, { id: "asc" }],
      });

      const totalsMap = new Map<string, { amount: Prisma.Decimal; paymentCount: number }>();
      const seriesMap = new Map<
        string,
        { period: string; currency: string; amount: Prisma.Decimal; paymentCount: number }
      >();

      for (const payment of payments) {
        const amount = new Prisma.Decimal(payment.amount);
        const currency = payment.currency;
        const currentTotal = totalsMap.get(currency) ?? {
          amount: new Prisma.Decimal(0),
          paymentCount: 0,
        };
        currentTotal.amount = currentTotal.amount.plus(amount);
        currentTotal.paymentCount += 1;
        totalsMap.set(currency, currentTotal);

        const timestamp = payment.paidAt ?? payment.createdAt;
        const period = formatPeriodBucket(timestamp, query.groupBy);
        const key = `${period}|${currency}`;
        const bucket = seriesMap.get(key) ?? {
          period,
          currency,
          amount: new Prisma.Decimal(0),
          paymentCount: 0,
        };
        bucket.amount = bucket.amount.plus(amount);
        bucket.paymentCount += 1;
        seriesMap.set(key, bucket);
      }

      const totalsByCurrency: CurrencyTotal[] = [...totalsMap.entries()]
        .map(([currency, total]) => ({
          currency,
          amount: decimalToString(total.amount),
          paymentCount: total.paymentCount,
        }))
        .sort((a, b) => a.currency.localeCompare(b.currency));

      const series = [...seriesMap.values()]
        .map((bucket) => ({
          period: bucket.period,
          currency: bucket.currency,
          amount: decimalToString(bucket.amount),
          paymentCount: bucket.paymentCount,
        }))
        .sort((a, b) => a.period.localeCompare(b.period) || a.currency.localeCompare(b.currency));

      return {
        groupBy: query.groupBy,
        totalsByCurrency,
        series,
      };
    },

    async getServiceAnalytics(query: PaginatedDateRangeQuery) {
      const prisma = dependencies.getPrismaClient();
      const createdFilter = createdAtFilter(query);
      const dateWhere = createdFilter ? { createdAt: createdFilter } : {};

      const [requestStatusGroups, serviceRequestGroups, workOrderGroups, services] =
        await Promise.all([
          prisma.serviceRequest.groupBy({
            by: ["status"],
            where: { deletedAt: null, ...dateWhere },
            _count: { _all: true },
          }),
          prisma.serviceRequest.groupBy({
            by: ["serviceId"],
            where: { deletedAt: null, ...dateWhere },
            _count: { _all: true },
          }),
          prisma.workOrder.groupBy({
            by: ["serviceId", "status"],
            where: {
              deletedAt: null,
              status: { in: ["COMPLETED", "CANCELLED"] },
              ...dateWhere,
            },
            _count: { _all: true },
          }),
          prisma.service.findMany({
            where: { deletedAt: null },
            select: { id: true, name: true, slug: true },
          }),
        ]);

      const serviceLookup = new Map(services.map((service) => [service.id, service]));
      const statsMap = new Map<
        string,
        {
          serviceId: string;
          serviceName: string;
          slug: string;
          requestCount: number;
          completedCount: number;
          cancelledCount: number;
        }
      >();

      const ensureEntry = (serviceId: string) => {
        let entry = statsMap.get(serviceId);
        if (!entry) {
          const info = serviceLookup.get(serviceId);
          entry = {
            serviceId,
            serviceName: info?.name ?? "Unknown Service",
            slug: info?.slug ?? "",
            requestCount: 0,
            completedCount: 0,
            cancelledCount: 0,
          };
          statsMap.set(serviceId, entry);
        }
        return entry;
      };

      for (const row of serviceRequestGroups) {
        ensureEntry(row.serviceId).requestCount = row._count._all;
      }
      for (const row of workOrderGroups) {
        const entry = ensureEntry(row.serviceId);
        if (row.status === "COMPLETED") entry.completedCount += row._count._all;
        if (row.status === "CANCELLED") entry.cancelledCount += row._count._all;
      }

      const sorted = sortByCount(
        [...statsMap.values()],
        (item) => item.requestCount,
        (item) => item.serviceName,
        query.sortOrder,
      );

      const statusCounts = countMap(
        requestStatusGroups.map((row) => ({ key: row.status, count: row._count._all })),
      );
      const completedServices = [...statsMap.values()].reduce(
        (sum, item) => sum + item.completedCount,
        0,
      );
      const cancelledServices = [...statsMap.values()].reduce(
        (sum, item) => sum + item.cancelledCount,
        0,
      );

      return {
        statusDistribution: {
          REQUESTED: statusCounts.REQUESTED ?? 0,
          APPROVED: statusCounts.APPROVED ?? 0,
          REJECTED: statusCounts.REJECTED ?? 0,
          CANCELLED: statusCounts.CANCELLED ?? 0,
        },
        completedServices,
        cancelledServices,
        ...paginate(sorted, query.page, query.pageSize),
      };
    },

    async getTechnicianAnalytics(query: PaginatedDateRangeQuery) {
      const prisma = dependencies.getPrismaClient();
      const createdFilter = createdAtFilter(query);
      const dateWhere = createdFilter ? { createdAt: createdFilter } : {};

      const [technicians, assignmentGroups, appointmentGroups] = await Promise.all([
        prisma.technicianProfile.findMany({
          where: { deletedAt: null, user: { is: { role: "TECHNICIAN", deletedAt: null } } },
          select: {
            id: true,
            isAvailable: true,
            user: { select: { id: true, firstName: true, lastName: true } },
          },
        }),
        prisma.assignment.groupBy({
          by: ["technicianProfileId", "status"],
          where: createdFilter ? { assignedAt: createdFilter } : {},
          _count: { _all: true },
        }),
        prisma.appointment.groupBy({
          by: ["technicianProfileId", "status"],
          where: dateWhere,
          _count: { _all: true },
        }),
      ]);

      const statsMap = new Map<
        string,
        {
          technicianProfileId: string;
          userId: string;
          name: string;
          isAvailable: boolean;
          activeAssignments: number;
          completedWorkOrders: number;
          declinedAssignments: number;
          appointments: {
            total: number;
            scheduled: number;
            inProgress: number;
            completed: number;
            cancelled: number;
          };
        }
      >();

      for (const tech of technicians) {
        statsMap.set(tech.id, {
          technicianProfileId: tech.id,
          userId: tech.user.id,
          name: `${tech.user.firstName} ${tech.user.lastName}`.trim(),
          isAvailable: tech.isAvailable,
          activeAssignments: 0,
          completedWorkOrders: 0,
          declinedAssignments: 0,
          appointments: {
            total: 0,
            scheduled: 0,
            inProgress: 0,
            completed: 0,
            cancelled: 0,
          },
        });
      }

      for (const row of assignmentGroups) {
        const entry = statsMap.get(row.technicianProfileId);
        if (!entry) continue;
        const count = row._count._all;
        if (row.status === "PENDING" || row.status === "ACCEPTED") {
          entry.activeAssignments += count;
        } else if (row.status === "COMPLETED") {
          entry.completedWorkOrders += count;
        } else if (row.status === "DECLINED") {
          entry.declinedAssignments += count;
        }
      }

      for (const row of appointmentGroups) {
        const entry = statsMap.get(row.technicianProfileId);
        if (!entry) continue;
        const count = row._count._all;
        entry.appointments.total += count;
        if (row.status === "SCHEDULED" || row.status === "CONFIRMED") {
          entry.appointments.scheduled += count;
        } else if (row.status === "IN_PROGRESS") {
          entry.appointments.inProgress += count;
        } else if (row.status === "COMPLETED") {
          entry.appointments.completed += count;
        } else if (row.status === "CANCELLED") {
          entry.appointments.cancelled += count;
        }
      }

      const sorted = sortByCount(
        [...statsMap.values()],
        (item) => item.completedWorkOrders,
        (item) => item.name,
        query.sortOrder,
      );

      return paginate(sorted, query.page, query.pageSize);
    },

    async getCustomerAnalytics(query: CustomerAnalyticsQuery) {
      const prisma = dependencies.getPrismaClient();
      const createdFilter = createdAtFilter(query);
      const dateWhere = createdFilter ? { createdAt: createdFilter } : {};

      const [customers, requestGroups] = await Promise.all([
        prisma.customerProfile.findMany({
          where: { user: { is: { role: "CUSTOMER", deletedAt: null } }, ...dateWhere },
          select: {
            id: true,
            createdAt: true,
            user: { select: { id: true, firstName: true, lastName: true } },
          },
        }),
        prisma.serviceRequest.groupBy({
          by: ["customerId", "status"],
          where: { deletedAt: null, ...dateWhere },
          _count: { _all: true },
        }),
      ]);

      const trendMap = new Map<string, number>();
      const customerMap = new Map<
        string,
        {
          customerProfileId: string;
          userId: string;
          name: string;
          totalRequests: number;
          approvedRequests: number;
          rejectedRequests: number;
          cancelledRequests: number;
        }
      >();

      for (const customer of customers) {
        const period = formatPeriodBucket(customer.createdAt, query.groupBy);
        trendMap.set(period, (trendMap.get(period) ?? 0) + 1);
        customerMap.set(customer.id, {
          customerProfileId: customer.id,
          userId: customer.user.id,
          name: `${customer.user.firstName} ${customer.user.lastName}`.trim(),
          totalRequests: 0,
          approvedRequests: 0,
          rejectedRequests: 0,
          cancelledRequests: 0,
        });
      }

      for (const row of requestGroups) {
        const entry = customerMap.get(row.customerId);
        if (!entry) continue;
        const count = row._count._all;
        entry.totalRequests += count;
        if (row.status === "APPROVED") entry.approvedRequests += count;
        if (row.status === "REJECTED") entry.rejectedRequests += count;
        if (row.status === "CANCELLED") entry.cancelledRequests += count;
      }

      const registrationTrends = [...trendMap.entries()]
        .map(([period, count]) => ({ period, count }))
        .sort((a, b) => a.period.localeCompare(b.period));

      const sorted = sortByCount(
        [...customerMap.values()],
        (item) => item.totalRequests,
        (item) => item.name,
        query.sortOrder,
      );

      return {
        groupBy: query.groupBy,
        totalCustomers: customers.length,
        registrationTrends,
        ...paginate(sorted, query.page, query.pageSize),
      };
    },

    async getReviewAnalytics(query: DateRangeQuery) {
      const prisma = dependencies.getPrismaClient();
      const createdFilter = createdAtFilter(query);
      const dateWhere = createdFilter ? { createdAt: createdFilter } : {};

      const [aggregate, ratingGroups, publishedCount] = await Promise.all([
        prisma.review.aggregate({
          where: dateWhere,
          _avg: { rating: true },
          _count: { _all: true },
        }),
        prisma.review.groupBy({
          by: ["rating"],
          where: dateWhere,
          _count: { _all: true },
        }),
        prisma.review.count({
          where: { ...dateWhere, isPublished: true },
        }),
      ]);

      const distribution: Record<"1" | "2" | "3" | "4" | "5", number> = {
        "1": 0,
        "2": 0,
        "3": 0,
        "4": 0,
        "5": 0,
      };
      for (const row of ratingGroups) {
        const key = String(row.rating) as "1" | "2" | "3" | "4" | "5";
        if (key in distribution) {
          distribution[key] = row._count._all;
        }
      }

      const totalReviews = aggregate._count._all;
      const averageRating =
        totalReviews > 0 && aggregate._avg.rating !== null
          ? Number(aggregate._avg.rating.toFixed(2))
          : null;

      return {
        totalReviews,
        publishedReviews: publishedCount,
        unpublishedReviews: Math.max(0, totalReviews - publishedCount),
        averageRating,
        ratingDistribution: distribution,
      };
    },

    async getOperationalAnalytics(query: OperationalReportQuery) {
      const prisma = dependencies.getPrismaClient();
      const createdFilter = createdAtFilter(query);

      const [completedWorkOrders, appointments, reviewedRequests] = await Promise.all([
        prisma.workOrder.findMany({
          where: {
            deletedAt: null,
            status: "COMPLETED",
            ...(createdFilter ? { completedAt: createdFilter } : {}),
          },
          select: { completedAt: true, createdAt: true },
        }),
        prisma.appointment.findMany({
          where: createdFilter ? { createdAt: createdFilter } : {},
          select: { status: true, createdAt: true },
        }),
        prisma.serviceRequest.findMany({
          where: {
            deletedAt: null,
            status: { in: ["APPROVED", "REJECTED"] },
            ...(createdFilter ? { reviewedAt: createdFilter } : {}),
          },
          select: { status: true, reviewedAt: true, createdAt: true },
        }),
      ]);

      const completionMap = new Map<string, number>();
      for (const wo of completedWorkOrders) {
        const period = formatPeriodBucket(wo.completedAt ?? wo.createdAt, query.groupBy);
        completionMap.set(period, (completionMap.get(period) ?? 0) + 1);
      }

      const appointmentMap = new Map<
        string,
        { period: string; total: number; completed: number; cancelled: number }
      >();
      for (const appt of appointments) {
        const period = formatPeriodBucket(appt.createdAt, query.groupBy);
        const bucket = appointmentMap.get(period) ?? {
          period,
          total: 0,
          completed: 0,
          cancelled: 0,
        };
        bucket.total += 1;
        if (appt.status === "COMPLETED") bucket.completed += 1;
        if (appt.status === "CANCELLED") bucket.cancelled += 1;
        appointmentMap.set(period, bucket);
      }

      const requestTrendMap = new Map<
        string,
        { period: string; approved: number; rejected: number }
      >();
      for (const req of reviewedRequests) {
        const period = formatPeriodBucket(req.reviewedAt ?? req.createdAt, query.groupBy);
        const bucket = requestTrendMap.get(period) ?? { period, approved: 0, rejected: 0 };
        if (req.status === "APPROVED") bucket.approved += 1;
        if (req.status === "REJECTED") bucket.rejected += 1;
        requestTrendMap.set(period, bucket);
      }

      return {
        groupBy: query.groupBy,
        workOrderCompletionTrends: [...completionMap.entries()]
          .map(([period, completedCount]) => ({ period, completedCount }))
          .sort((a, b) => a.period.localeCompare(b.period)),
        appointmentTrends: [...appointmentMap.values()].sort((a, b) =>
          a.period.localeCompare(b.period),
        ),
        requestDecisionTrends: [...requestTrendMap.values()].sort((a, b) =>
          a.period.localeCompare(b.period),
        ),
      };
    },

    async getCustomerSummary(userId: string, query: DateRangeQuery) {
      const prisma = dependencies.getPrismaClient();
      const profile = await prisma.customerProfile.findUnique({
        where: { userId },
        select: { id: true },
      });
      if (!profile) throw profileNotFound("customer");

      const createdFilter = createdAtFilter(query);
      const dateWhere = createdFilter ? { createdAt: createdFilter } : {};
      const customerId = profile.id;

      const [reqGroups, woGroups, invGroups, paidGroups, reviewAggregate] = await Promise.all([
        prisma.serviceRequest.groupBy({
          by: ["status"],
          where: { customerId, deletedAt: null, ...dateWhere },
          _count: { _all: true },
        }),
        prisma.workOrder.groupBy({
          by: ["status"],
          where: { customerId, deletedAt: null, ...dateWhere },
          _count: { _all: true },
        }),
        prisma.invoice.groupBy({
          by: ["status"],
          where: { customerProfileId: customerId, ...dateWhere },
          _count: { _all: true },
        }),
        prisma.payment.groupBy({
          by: ["currency"],
          where: {
            customerProfileId: customerId,
            provider: "STRIPE",
            status: "SUCCEEDED",
            ...(createdFilter ? { paidAt: createdFilter } : {}),
          },
          _sum: { amount: true },
          _count: { _all: true },
        }),
        prisma.review.aggregate({
          where: { customerId, ...dateWhere },
          _avg: { rating: true },
          _count: { _all: true },
        }),
      ]);

      const reqCounts = countMap(reqGroups.map((r) => ({ key: r.status, count: r._count._all })));
      const woCounts = countMap(woGroups.map((r) => ({ key: r.status, count: r._count._all })));
      const invCounts = countMap(invGroups.map((r) => ({ key: r.status, count: r._count._all })));
      const totalPaidByCurrency: CurrencyTotal[] = paidGroups
        .map((row) => ({
          currency: row.currency,
          amount: decimalToString(row._sum.amount),
          paymentCount: row._count._all,
        }))
        .sort((a, b) => a.currency.localeCompare(b.currency));

      return {
        serviceRequests: {
          total: Object.values(reqCounts).reduce((sum, n) => sum + n, 0),
          requested: reqCounts.REQUESTED ?? 0,
          approved: reqCounts.APPROVED ?? 0,
          rejected: reqCounts.REJECTED ?? 0,
          cancelled: reqCounts.CANCELLED ?? 0,
        },
        workOrders: {
          total: Object.values(woCounts).reduce((sum, n) => sum + n, 0),
          active:
            (woCounts.APPROVED ?? 0) +
            (woCounts.SCHEDULED ?? 0) +
            (woCounts.IN_PROGRESS ?? 0) +
            (woCounts.ON_HOLD ?? 0),
          completed: woCounts.COMPLETED ?? 0,
          cancelled: woCounts.CANCELLED ?? 0,
        },
        invoices: {
          total: Object.values(invCounts).reduce((sum, n) => sum + n, 0),
          unpaid: (invCounts.UNPAID ?? 0) + (invCounts.OVERDUE ?? 0),
          partiallyPaid: invCounts.PARTIALLY_PAID ?? 0,
          paid: invCounts.PAID ?? 0,
          cancelled: invCounts.CANCELLED ?? 0,
        },
        totalPaidByCurrency,
        reviews: {
          total: reviewAggregate._count._all,
          averageRating:
            reviewAggregate._count._all > 0 && reviewAggregate._avg.rating !== null
              ? Number(reviewAggregate._avg.rating.toFixed(2))
              : null,
        },
      };
    },

    async getTechnicianSummary(userId: string, query: DateRangeQuery) {
      const prisma = dependencies.getPrismaClient();
      const profile = await prisma.technicianProfile.findUnique({
        where: { userId, deletedAt: null },
        select: { id: true, isAvailable: true },
      });
      if (!profile) throw profileNotFound("technician");

      const createdFilter = createdAtFilter(query);
      const technicianProfileId = profile.id;

      const [assignmentGroups, appointmentGroups] = await Promise.all([
        prisma.assignment.groupBy({
          by: ["status"],
          where: {
            technicianProfileId,
            ...(createdFilter ? { assignedAt: createdFilter } : {}),
          },
          _count: { _all: true },
        }),
        prisma.appointment.groupBy({
          by: ["status"],
          where: {
            technicianProfileId,
            ...(createdFilter ? { createdAt: createdFilter } : {}),
          },
          _count: { _all: true },
        }),
      ]);

      const asnCounts = countMap(
        assignmentGroups.map((r) => ({ key: r.status, count: r._count._all })),
      );
      const apptCounts = countMap(
        appointmentGroups.map((r) => ({ key: r.status, count: r._count._all })),
      );

      const pendingAssignments = asnCounts.PENDING ?? 0;
      const acceptedAssignments = asnCounts.ACCEPTED ?? 0;
      const completedWorkOrders = asnCounts.COMPLETED ?? 0;

      return {
        isAvailable: profile.isAvailable,
        assignments: {
          total: Object.values(asnCounts).reduce((sum, n) => sum + n, 0),
          pending: pendingAssignments,
          accepted: acceptedAssignments,
          declined: asnCounts.DECLINED ?? 0,
          completed: completedWorkOrders,
          cancelled: asnCounts.CANCELLED ?? 0,
        },
        completedWorkOrders,
        appointments: {
          total: Object.values(apptCounts).reduce((sum, n) => sum + n, 0),
          scheduled: (apptCounts.SCHEDULED ?? 0) + (apptCounts.CONFIRMED ?? 0),
          inProgress: apptCounts.IN_PROGRESS ?? 0,
          completed: apptCounts.COMPLETED ?? 0,
          cancelled: apptCounts.CANCELLED ?? 0,
        },
        workload: {
          activeAssignments: pendingAssignments + acceptedAssignments,
          upcomingAppointments: (apptCounts.SCHEDULED ?? 0) + (apptCounts.CONFIRMED ?? 0),
          inProgressAppointments: apptCounts.IN_PROGRESS ?? 0,
        },
      };
    },
  };
}

export const reportService = createReportService({ getPrismaClient });
