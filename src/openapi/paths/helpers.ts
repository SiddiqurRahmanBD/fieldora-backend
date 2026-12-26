import type { RouteConfig } from "@asteasolutions/zod-to-openapi";

const errorComponents: Record<number, string> = {
  400: "BadRequest",
  401: "Unauthorized",
  403: "Forbidden",
  404: "NotFound",
  409: "Conflict",
  413: "PayloadTooLarge",
  429: "TooManyRequests",
  500: "InternalServerError",
  502: "BadGateway",
  503: "ServiceUnavailable",
};

export function responseRef(name: string) {
  return { $ref: `#/components/responses/${name}` };
}

export function parameterRef(name: string) {
  return { $ref: `#/components/parameters/${name}` };
}

export function requestSchemaRef(name: string) {
  return { $ref: `#/components/schemas/${name}` };
}

export function operationResponses(
  successName: string,
  statusCode: 200 | 201,
  errorCodes: number[],
): RouteConfig["responses"] {
  const responses: RouteConfig["responses"] = {
    [statusCode]: responseRef(successName),
    429: responseRef("TooManyRequests"),
    503: responseRef("ServiceUnavailable"),
  };
  for (const code of errorCodes) {
    const component = errorComponents[code];
    if (!component) throw new Error(`No shared OpenAPI error response is registered for ${code}.`);
    responses[code] = responseRef(component);
  }
  return responses;
}

export function bearerRoles(roles: readonly string[]) {
  return {
    security: [{ BearerAccessToken: [] }],
    "x-required-roles": [...roles],
  };
}

export const everyRole = ["CUSTOMER", "TECHNICIAN", "ADMIN"] as const;
