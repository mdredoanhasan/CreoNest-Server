import type { Request } from "express";
import { AppError } from "./AppError";

export function getAuthenticatedUser(request: Request) {
  if (!request.user) throw new AppError("Authentication is required.", 401);
  return request.user;
}

export function getAuthenticatedUserId(request: Request) {
  const user = getAuthenticatedUser(request);
  return user.id ?? user._id.toString();
}
