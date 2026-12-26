import { Readable } from "node:stream";
import { v2 as cloudinary } from "cloudinary";
import { env } from "../config/env.js";
import { AppError } from "../shared/errors/app-error.js";

export interface StoredCloudinaryImage {
  publicId: string;
  format: string;
}

function configureCloudinary(): void {
  if (!env.CLOUDINARY_CLOUD_NAME || !env.CLOUDINARY_API_KEY || !env.CLOUDINARY_API_SECRET) {
    throw new AppError("File uploads are not configured.", 503, "UPLOADS_NOT_CONFIGURED");
  }
  cloudinary.config({
    cloud_name: env.CLOUDINARY_CLOUD_NAME,
    api_key: env.CLOUDINARY_API_KEY,
    api_secret: env.CLOUDINARY_API_SECRET,
    secure: true,
  });
}

export const cloudinaryStorage = {
  async upload(buffer: Buffer, publicId: string, folder: string): Promise<StoredCloudinaryImage> {
    configureCloudinary();
    return new Promise((resolve, reject) => {
      const stream = cloudinary.uploader.upload_stream(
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
    const result = await cloudinary.uploader.destroy(publicId, {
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
    return cloudinary.utils.private_download_url(publicId, format, {
      resource_type: "image",
      type: "authenticated",
      expires_at: expiresAt,
    });
  },
};
