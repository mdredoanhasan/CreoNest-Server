import type { RequestHandler } from "express";
import { AppError } from "../utils/AppError";

function requireRole(role: "admin" | "seller" | "buyer"): RequestHandler {
  return (request, _response, next) => {
    if (!request.user) {
      next(new AppError("Authentication is required.", 401));
      return;
    }
    if (request.user.role !== role) {
      next(new AppError(`${role[0].toUpperCase()}${role.slice(1)} access is required.`, 403));
      return;
    }
    next();
  };
}

export const verifyAdmin = requireRole("admin");
export const verifySeller = requireRole("seller");
export const verifyBuyer = requireRole("buyer");
