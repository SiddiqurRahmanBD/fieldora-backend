# Fieldora backend

## API documentation

The generated OpenAPI 3.1.0 document currently describes 90 API operations. With the default local port, open [Swagger UI](http://localhost:3000/api-docs) or download the [raw OpenAPI JSON](http://localhost:3000/api-docs/openapi.json). If `PORT` is changed, replace `3000` with the configured port.

Bearer authentication is documented for secured operations. Swagger UI is configured for documentation browsing only; interactive API requests are disabled. Documented `CUSTOMER`, `TECHNICIAN`, and `ADMIN` role restrictions are enforced by the API middleware. The `RefreshCookie` scheme is also documented, but Swagger UI cannot manually read or set the application's HttpOnly refresh cookie; refresh and logout depend on a cookie already held by the same-origin browser session.

The Stripe webhook is documented at `POST /api/v1/payments/stripe/webhook`. It uses the `stripe-signature` header and verifies the exact raw `application/json` body; it does not use Bearer authentication. Work-order image uploads use `multipart/form-data` with one `file` field containing a JPEG, PNG, or WEBP image up to 5 MiB. Technician attachment responses may include a five-minute signed private delivery URL; customer and admin attachment metadata responses do not.

Customers can submit one 1–5 star review for each of their completed work orders and retrieve only their own reviews. New reviews are unpublished until an administrator publishes them; administrators can list, filter, retrieve, publish, and unpublish reviews.

Documentation is enabled by default outside production and disabled by default in production. Set `OPENAPI_DOCS_ENABLED=true` to expose the docs in production, or `OPENAPI_DOCS_ENABLED=false` to keep them disabled in any environment. When disabled, both documentation endpoints return the normal application 404 response.

OpenAPI describes the current public request and response contracts; it does not enforce authentication, roles, or business rules. The 90-operation count excludes the root and API-versioned health endpoints. Swagger UI Try It Out is disabled, and browser-level verification of the raw-body Stripe signature contract remains the responsibility of the API middleware.

## Cloudinary work-order attachments

Configure `CLOUDINARY_CLOUD_NAME`, `CLOUDINARY_API_KEY`, and `CLOUDINARY_API_SECRET` together to enable uploads. The settings are optional for application startup; upload requests return a standard `503` error if they are absent. See [work execution documentation](src/modules/work-execution/README.md) for endpoints, role rules, file policy, and private delivery details.

Uploads accept a single JPEG, PNG, or WEBP image with a maximum size of 5 MB. Assets use Cloudinary's authenticated delivery type. The database stores the Cloudinary public ID in `WorkOrderAttachment.storageKey` and never stores an unrestricted public URL. Customers currently receive attachment metadata only; customer image delivery is deferred.

No Prisma schema change or migration draft was needed for this integration. No migration was applied.

## Initial Admin and demo setup

Public registration and Google registration create `CUSTOMER` accounts only. There is no public Admin registration or role-assignment endpoint. To provision the initial Admin, provide a valid PostgreSQL `DATABASE_URL` through the operator's private runtime environment and run `pnpm admin:bootstrap`. The interactive CLI collects the Admin name and email and prompts for the password twice without displaying it. See [authentication and Admin provisioning](src/modules/auth/README.md) for the workflow and recovery notes.

The bootstrap command refuses to create an Admin if any Admin record exists, including inactive and soft-deleted accounts. For an evaluation demo, provision the account with this command and share its login details privately through the approved evaluator channel. Do not commit or publish real demo credentials or default passwords.
