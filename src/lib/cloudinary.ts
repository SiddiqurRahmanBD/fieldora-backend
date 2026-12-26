import { Readable } from "node:stream";
import { v2 as cloudinary } from "cloudinary";
import { env } from "../config/env.js";
import { AppError } from "../shared/errors/app-error.js";

export interface StoredCloudinaryImage {
  publicId: string;
  format: string;
}

type CloudinarySdk = Pick<typeof cloudinary, "config" | "uploader" | "utils">;

interface CloudinaryConfiguration {
  cloudName: string | undefined;
  apiKey: string | undefined;
  apiSecret: string | undefined;
}

export function createCloudinaryStorage(
  sdk: CloudinarySdk,
  getConfiguration: () => CloudinaryConfiguration,
) {
  function configureCloudinary(): void {
    const configuration = getConfiguration();
    if (!configuration.cloudName || !configuration.apiKey || !configuration.apiSecret) {
      throw new AppError("File uploads are not configured.", 503, "UPLOADS_NOT_CONFIGURED");
    }
    sdk.config({
      cloud_name: configuration.cloudName,
      api_key: configuration.apiKey,
      api_secret: configuration.apiSecret,
      secure: true,
    });
  }

  return {
    async upload(buffer: Buffer, publicId: string, folder: string): Promise<StoredCloudinaryImage> {
      configureCloudinary();
      return new Promise((resolve, reject) => {
        const stream = sdk.uploader.upload_stream(
          {
            folder,
            public_id: publicId,
            resource_type: "image",
            type: "authenticated",
            overwrite: false,
            unique_filename: false,
          },
          (error, result) => {
            if (error || !result) {
              reject(error ?? new Error("Cloudinary returned no upload result."));
              return;
            }
            resolve({ publicId: result.public_id, format: result.format });
          },
        );
        Readable.from(buffer).pipe(stream);
      });
    },

    async remove(publicId: string): Promise<void> {
      configureCloudinary();
      const result = await sdk.uploader.destroy(publicId, {
        resource_type: "image",
        type: "authenticated",
        invalidate: true,
      });
      if (result.result !== "ok" && result.result !== "not found") {
        throw new Error("Cloudinary did not confirm asset deletion.");
      }
    },

    privateDownloadUrl(publicId: string, format: string, expiresAt: number): string {
      configureCloudinary();
      return sdk.utils.private_download_url(publicId, format, {
        resource_type: "image",
        type: "authenticated",
        expires_at: expiresAt,
      });
    },
  };
}

export const cloudinaryStorage = createCloudinaryStorage(cloudinary, () => ({
  cloudName: env.CLOUDINARY_CLOUD_NAME,
  apiKey: env.CLOUDINARY_API_KEY,
  apiSecret: env.CLOUDINARY_API_SECRET,
}));
