import type { RequestHandler } from "express";
import multer, { type FileFilterCallback } from "multer";
import { AppError } from "../../shared/errors/app-error.js";

const maxFileSize = 5 * 1024 * 1024;
const allowedMimeTypes = new Set(["image/jpeg", "image/png", "image/webp"]);
export const isAllowedAttachmentMimeType = (mimeType: string): boolean =>
  allowedMimeTypes.has(mimeType);

const parser = multer({
  storage: multer.memoryStorage(),
  limits: { fileSize: maxFileSize, files: 1, fields: 0, parts: 1 },
  fileFilter(_request, file, callback: FileFilterCallback) {
    if (!isAllowedAttachmentMimeType(file.mimetype)) {
      callback(
        new AppError("Only JPEG, PNG, and WEBP images are accepted.", 400, "UNSUPPORTED_FILE_TYPE"),
      );
      return;
    }
    callback(null, true);
  },
}).single("file");

export const parseAttachmentUpload: RequestHandler = (request, response, next) => {
  parser(request, response, (error: unknown) => {
    if (error instanceof multer.MulterError) {
      if (error.code === "LIMIT_FILE_SIZE") {
        next(new AppError("The image must not exceed 5 MB.", 413, "FILE_TOO_LARGE"));
        return;
      }
      next(new AppError("Upload exactly one image using the file field.", 400, "INVALID_UPLOAD"));
      return;
    }
    next(error);
  });
};

export const validateImageSignature: RequestHandler = (request, _response, next) => {
  const file = request.file;
  if (!file) {
    next(new AppError("An image file is required.", 400, "FILE_REQUIRED"));
    return;
  }
  const bytes = file.buffer;
  const jpeg =
    file.mimetype === "image/jpeg" &&
    bytes.length >= 3 &&
    bytes[0] === 0xff &&
    bytes[1] === 0xd8 &&
    bytes[2] === 0xff;
  const png =
    file.mimetype === "image/png" &&
    bytes.length >= 8 &&
    bytes.subarray(0, 8).equals(Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]));
  const webp =
    file.mimetype === "image/webp" &&
    bytes.length >= 12 &&
    bytes.toString("ascii", 0, 4) === "RIFF" &&
    bytes.toString("ascii", 8, 12) === "WEBP";
  if (!jpeg && !png && !webp) {
    next(
      new AppError(
        "The image content does not match an allowed image format.",
        400,
        "INVALID_FILE_SIGNATURE",
      ),
    );
    return;
  }
  next();
};
