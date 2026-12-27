import type { Response } from "express";

export function sendResponse<T>(response: Response, statusCode: number, data: T, message?: string) {
  return response.status(statusCode).json({
    success: true,
    ...(message ? { message } : {}),
    data,
  });
}
