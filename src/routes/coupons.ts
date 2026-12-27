import { Router } from "express";
import { ObjectId } from "mongodb";
import { z } from "zod";
import { getDatabase } from "../config/db";
import { verifyAdmin } from "../middleware/verifyRole";
import { verifyToken } from "../middleware/verifyToken";
import type { Coupon, UserDocument } from "../types";
import { asyncHandler } from "../utils/asyncHandler";
import { AppError } from "../utils/AppError";
import { getAuthenticatedUser } from "../utils/requestUser";
import { sendResponse } from "../utils/sendResponse";
import { parseInput } from "../utils/validation";

const router = Router();

router.get("/", verifyToken, verifyAdmin, asyncHandler(async (request, response) => {
  const user = getAuthenticatedUser(request);
  const coupons = user.coupons ?? [];
  sendResponse(response, 200, {
    items: coupons.map((coupon) => ({
      _id: coupon._id,
      code: coupon.code,
      discountPercent: coupon.amount,
      expiresAt: coupon.expiresAt,
      usageLimit: coupon.usageLimit,
      usageCount: coupon.usageCount,
    })),
  });
}));

router.post("/", verifyToken, verifyAdmin, asyncHandler(async (request, response) => {
  const input = parseInput(z.object({
    code: z.string().trim().min(3).max(30).regex(/^[A-Za-z0-9_-]+$/),
    discountPercent: z.coerce.number().int().min(1).max(100),
    expiresAt: z.string().date(),
    usageLimit: z.coerce.number().int().positive().max(100000),
  }), request.body);
  const user = getAuthenticatedUser(request);
  const code = input.code.toUpperCase();
  if ((user.coupons ?? []).some((coupon) => coupon.code === code)) {
    throw new AppError("A coupon with this code already exists.", 409);
  }
  const expiresAt = new Date(`${input.expiresAt}T23:59:59.999Z`);
  if (expiresAt <= new Date()) throw new AppError("Coupon expiry must be in the future.", 400);
  const coupon: Coupon = {
    _id: new ObjectId().toString(),
    code,
    discountType: "percent",
    amount: input.discountPercent,
    expiresAt,
    usageLimit: input.usageLimit,
    usageCount: 0,
    usedBy: [],
  };
  await (await getDatabase()).collection<UserDocument>("users").updateOne(
    { $or: [{ id: user.id ?? user._id.toString() }, { _id: user._id }] },
    { $push: { coupons: coupon } },
  );
  sendResponse(response, 201, {
    coupon: {
      _id: coupon._id,
      code: coupon.code,
      discountPercent: coupon.amount,
      expiresAt: coupon.expiresAt,
      usageLimit: coupon.usageLimit,
      usageCount: coupon.usageCount,
    },
  }, "Coupon created.");
}));

router.delete("/", verifyToken, verifyAdmin, asyncHandler(async (request, response) => {
  const couponId = request.query.id;
  if (typeof couponId !== "string" || !ObjectId.isValid(couponId)) {
    throw new AppError("A valid coupon ID is required.", 400);
  }
  const user = getAuthenticatedUser(request);
  const result = await (await getDatabase()).collection<UserDocument>("users").updateOne(
    { $or: [{ id: user.id ?? user._id.toString() }, { _id: user._id }] },
    { $pull: { coupons: { _id: couponId } } },
  );
  if (result.modifiedCount !== 1) throw new AppError("Coupon not found.", 404);
  sendResponse(response, 200, { id: couponId }, "Coupon deleted.");
}));

export default router;
