import { Router } from "express";
import swaggerUi from "swagger-ui-express";
import { env } from "../config/env.js";
import { openApiDocument } from "../openapi/index.js";

export function createOpenApiRoutes(enabled: boolean): ReturnType<typeof Router> {
  const router: ReturnType<typeof Router> = Router();
  if (!enabled) return router;

  router.get("/api-docs/openapi.json", (_request, response) => {
    response.type("application/json").json(openApiDocument);
  });

  router.use(
    "/api-docs",
    swaggerUi.serve,
    swaggerUi.setup(undefined, {
      customSiteTitle: "Fieldora API",
      swaggerOptions: {
        url: "/api-docs/openapi.json",
        validatorUrl: null,
        persistAuthorization: false,
        supportedSubmitMethods: [],
        deepLinking: true,
        docExpansion: "list",
        defaultModelsExpandDepth: 2,
      },
    }),
  );

  return router;
}

// Mounted at the application root, outside /api/v1.
export const openApiRoutes: ReturnType<typeof Router> = createOpenApiRoutes(
  env.OPENAPI_DOCS_ENABLED,
);
