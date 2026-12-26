# Fieldora backend

## Cloudinary work-order attachments

Configure `CLOUDINARY_CLOUD_NAME`, `CLOUDINARY_API_KEY`, and `CLOUDINARY_API_SECRET` together to enable uploads. The settings are optional for application startup; upload requests return a standard `503` error if they are absent. See [work execution documentation](src/modules/work-execution/README.md) for endpoints, role rules, file policy, and private delivery details.

Uploads accept a single JPEG, PNG, or WEBP image with a maximum size of 5 MB. Assets use Cloudinary's authenticated delivery type. The database stores the Cloudinary public ID in `WorkOrderAttachment.storageKey` and never stores an unrestricted public URL. Customers currently receive attachment metadata only; customer image delivery is deferred.

No Prisma schema change or migration draft was needed for this integration. No migration was applied.
