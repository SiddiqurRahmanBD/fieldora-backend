# Fieldora backend

## API documentation

The generated OpenAPI 3.1.0 document currently describes 90 API operations. With the default local port, open [Swagger UI](http://localhost:3000/api-docs) or download the [raw OpenAPI JSON](http://localhost:3000/api-docs/openapi.json). If `PORT` is changed, replace `3000` with the configured port.

Bearer authentication is documented for secured operations. Swagger UI is configured for documentation browsing only; interactive API requests are disabled. Documented `CUSTOMER`, `TECHNICIAN`, and `ADMIN` role restrictions are enforced by the API middleware. The `RefreshCookie` scheme is also documented, but Swagger UI cannot manually read or set the application's HttpOnly refresh cookie; refresh and logout depend on a cookie already held by the same-origin browser session.

The Stripe webhook is documented at `POST /api/v1/payments/stripe/webhook`. It uses the `stripe-signature` header and verifies the exact raw `application/json` body; it does not use Bearer authentication. Work-order image uploads use `multipart/form-data` with one `file` field containing a JPEG, PNG, or WEBP image up to 5 MiB. Technician attachment responses may include a five-minute signed private delivery URL; customer and admin attachment metadata responses do not.

Customers can submit one 1–5 star review for each of their completed work orders and retrieve only their own reviews. New reviews are unpublished until an administrator publishes them; administrators can list, filter, retrieve, publish, and unpublish reviews.

Documentation is enabled by default outside production and disabled by default in production. Set `OPENAPI_DOCS_ENABLED=true` to expose the docs in production, or `OPENAPI_DOCS_ENABLED=false` to keep them disabled in any environment. When disabled, both documentation endpoints return the normal application 404 response.

OpenAPI describes the current public request and response contracts; it does not enforce authentication, roles, or business rules. The 90-operation count excludes the root and API-versioned health endpoints. Swagger UI Try It Out is disabled, and browser-level verification of the raw-body Stripe signature contract remains the responsibility of the API middleware.

## Rate limiting

The API applies request limits to reduce credential guessing, automated account abuse, and excess load. A shared Upstash Redis store keeps limits consistent across Vercel serverless instances. The initial policies are:

| Endpoint | Limit | Window | Key |
| --- | ---: | --- | --- |
| Login | 10 | 15 minutes | Client IP |
| Registration | 5 | 1 hour | Client IP |
| Google login | 10 | 15 minutes | Client IP |
| Refresh token | 30 | 15 minutes | Client IP |
| Password change | 5 | 15 minutes | Verified user ID + client IP |
| Google account linking | 5 | 15 minutes | Verified user ID + client IP |
| General API | 300 | 15 minutes | Client IP |

Create an Upstash Redis database and copy its HTTPS REST URL and REST token from the database's **REST API** section. Set `UPSTASH_REDIS_REST_URL` and `UPSTASH_REDIS_REST_TOKEN` together in Vercel's project **Settings → Environment Variables** for Production and Preview. Vercel production and preview require Redis and the HMAC secret even if `NODE_ENV` is missing or incorrectly set. An unknown Vercel deployment class also fails closed. `NODE_ENV=production` independently requires these settings outside Vercel. Production and preview reject a non-HTTPS URL. Redeploy after changing environment variables. Hosted production and preview never fall back to process-local memory. If Redis is unavailable, rate-limited API calls return a generic `503`.

Set a separate `RATE_LIMIT_HMAC_SECRET` in Vercel. Generate at least 32 cryptographically random bytes and encode them as unpadded Base64URL (for example, `node -e "console.log(require('node:crypto').randomBytes(32).toString('base64url'))"`). Startup validates the Base64URL encoding and decoded byte length; use the same value for every production instance. It must not be reused from JWT, Redis, Stripe, Google, or Cloudinary credentials. IP and user/IP inputs are HMAC-SHA256-derived before being sent to Redis; changing this secret resets the effective rate-limit buckets.

Local development, `vercel dev` (`VERCEL_ENV=development`), and automated tests use an in-memory store when Upstash settings are absent. The store is process-local and is not suitable for hosted production or preview. Stripe webhook requests, `/health`, `/api/v1/health`, `/api/v1/ready`, and OpenAPI documentation are outside the ordinary API limit.

Forwarded-IP trust is controlled explicitly by `RATE_LIMIT_TRUSTED_PROXY`. Leave it as `direct` to ignore forwarding headers and use the socket address (the local default). Set it to `vercel` only when every request actually passes through Vercel's trusted edge; startup requires `VERCEL=1` and a recognized `VERCEL_ENV`. In that mode, the resolver reads only the first valid IP in `x-forwarded-for`. Vercel documents that it overwrites this header at its edge to prevent IP spoofing. These environment indicators and settings are operator-controlled deployment assumptions, not cryptographic proof of request provenance. If the trusted Vercel header is missing or malformed, the request receives a generic `503` and is not placed in a shared unknown-IP bucket; this avoids letting one malformed request exhaust a bucket shared by other callers.

## Cloudinary work-order attachments

Configure `CLOUDINARY_CLOUD_NAME`, `CLOUDINARY_API_KEY`, and `CLOUDINARY_API_SECRET` together to enable uploads. The settings are optional for application startup; upload requests return a standard `503` error if they are absent. See [work execution documentation](src/modules/work-execution/README.md) for endpoints, role rules, file policy, and private delivery details.

Uploads accept a single JPEG, PNG, or WEBP image with a maximum size of 5 MB. Assets use Cloudinary's authenticated delivery type. The database stores the Cloudinary public ID in `WorkOrderAttachment.storageKey` and never stores an unrestricted public URL. Customers currently receive attachment metadata only; customer image delivery is deferred.

No Prisma schema change or migration draft was needed for this integration. No migration was applied.

## Initial Admin and demo setup

Public registration and Google registration create `CUSTOMER` accounts only. There is no public Admin registration or role-assignment endpoint. To provision the initial Admin, provide a valid PostgreSQL `DATABASE_URL` through the operator's private runtime environment and run `pnpm admin:bootstrap`. The interactive CLI collects the Admin name and email and prompts for the password twice without displaying it. See [authentication and Admin provisioning](src/modules/auth/README.md) for the workflow and recovery notes.

The bootstrap command refuses to create an Admin if any Admin record exists, including inactive and soft-deleted accounts. For an evaluation demo, provision the account with this command and share its login details privately through the approved evaluator channel. Do not commit or publish real demo credentials or default passwords.
