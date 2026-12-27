import type { ErrorRequestHandler } from "express";
import multer from "multer";
import { AppError } from "../utils/AppError";
import { env } from "../config/env";

export const errorHandler: ErrorRequestHandler = (error, _request, response, _next) => {
  const isMulterError = error instanceof multer.MulterError;
  const statusCode = error instanceof AppError
    ? error.statusCode
    : isMulterError
      ? error.code === "LIMIT_FILE_SIZE" ? 413 : 400
      : 500;
  const message = error instanceof AppError
    ? error.message
    : isMulterError
      ? error.code === "LIMIT_FILE_SIZE" ? "Uploaded file exceeds the allowed size." : "Uploaded file is invalid."
      : "Internal server error.";

  if (statusCode >= 500) {
    console.error(error);
  }

  response.status(statusCode).json({
    success: false,
    error: message,
    message: env.NODE_ENV === "production" && statusCode === 500
      ? "Internal server error."
      : message,
  });
};
