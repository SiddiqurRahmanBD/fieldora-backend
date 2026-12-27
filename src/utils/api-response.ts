import type { Response } from "express";

export interface ApiSuccess<T> {
  success: true;
  message: string;
  data: T;
}

export interface ApiErrorDetail {
  field?: string;
  code?: string;
  message: string;
}

export interface ApiFailure {
  success: false;
  message: string;
  errors: ApiErrorDetail[];
}

export interface PaginationInput {
  page: number;
  pageSize: number;
  totalItems: number;
}

export interface PaginatedData<T> {
  items: T[];
  pagination: PaginationInput & { totalPages: number };
}

export function sendSuccess<T>(
  response: Response,
  message: string,
  data: T,
  statusCode = 200,
): Response<ApiSuccess<T>> {
  return response.status(statusCode).json({ success: true, message, data });
}

export function sendCreated<T>(
  response: Response,
  message: string,
  data: T,
): Response<ApiSuccess<T>> {
  return sendSuccess(response, message, data, 201);
}

export function sendPaginated<T>(
  response: Response,
  message: string,
  items: T[],
  pagination: PaginationInput,
): Response<ApiSuccess<PaginatedData<T>>> {
  const { page, pageSize, totalItems } = pagination;
  if (
    !Number.isInteger(page) ||
    page < 1 ||
    !Number.isInteger(pageSize) ||
    pageSize < 1 ||
    !Number.isInteger(totalItems) ||
    totalItems < 0
  ) {
    throw new RangeError(
      "Pagination values must be positive integers, with totalItems non-negative.",
    );
  }

  return sendSuccess(
    response,
    message,
    {
      items,
      pagination: {
        page,
        pageSize,
        totalItems,
        totalPages: Math.ceil(totalItems / pageSize),
      },
    },
    200,
  );
}

export function sendFailure(
  response: Response,
  statusCode: number,
  message: string,
  errors: ApiErrorDetail[] = [],
): Response<ApiFailure> {
  return response.status(statusCode).json({ success: false, message, errors });
}

// FixItNow compatible sendResponse helper
export function sendResponse<T>(
  response: Response,
  data: {
    statusCode: number;
    success: boolean;
    message?: string;
    data: T;
  },
): Response {
  return response.status(data.statusCode).json({
    success: data.success,
    message: data.message,
    data: data.data,
  });
}
