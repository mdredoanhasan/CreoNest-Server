import { Router } from "express";
import { ObjectId } from "mongodb";
import { z } from "zod";
import { getDatabase } from "../config/db";
import { verifyAdmin } from "../middleware/verifyRole";
import { verifyToken } from "../middleware/verifyToken";
import type { OrderDocument, ProductDocument, UserDocument } from "../types";
import { asyncHandler } from "../utils/asyncHandler";
import { AppError } from "../utils/AppError";
import { toPublicOrder } from "./orders";
import { toPublicProduct } from "../utils/publicProduct";
import { getAuthenticatedUserId } from "../utils/requestUser";
import { sendResponse } from "../utils/sendResponse";
import { parseInput } from "../utils/validation";

const router = Router();
const usersCollection = () => getDatabase().then((database) => database.collection<UserDocument>("users"));

router.get("/users", verifyToken, verifyAdmin, asyncHandler(async (_request, response) => {
  const users = await (await usersCollection()).find().sort({ createdAt: -1 }).toArray();
  sendResponse(response, 200, {
    items: users.map((user) => ({
      _id: user.id ?? user._id.toString(),
      name: user.name,
      email: user.email,
      role: user.role,
      status: user.status ?? "active",
      createdAt: user.createdAt,
    })),
  });
}));

router.patch("/users", verifyToken, verifyAdmin, asyncHandler(async (request, response) => {
  const input = parseInput(z.object({
    id: z.string().min(1),
    role: z.enum(["admin", "seller", "buyer"]),
  }), request.body);
  const users = await usersCollection();
  const targetFilter = {
    $or: [
      { id: input.id },
      { _id: ObjectId.isValid(input.id) ? new ObjectId(input.id) : input.id },
    ],
  };
  const target = await users.findOne(targetFilter);
  if (!target) throw new AppError("User not found.", 404);
  if (target.role === "admin" && input.role !== "admin") {
    const adminCount = await users.countDocuments({ role: "admin" });
    if (adminCount <= 1) throw new AppError("The last administrator cannot be demoted.", 409);
  }
  await users.updateOne(targetFilter, { $set: { role: input.role } });
  sendResponse(response, 200, { id: input.id, role: input.role }, "User role updated.");
}));

router.patch("/users/status", verifyToken, verifyAdmin, asyncHandler(async (request, response) => {
  const input = parseInput(z.object({
    id: z.string().min(1),
    status: z.enum(["active", "blocked"]),
  }), request.body);
  const users = await usersCollection();
  const targetFilter = {
    $or: [
      { id: input.id },
      { _id: ObjectId.isValid(input.id) ? new ObjectId(input.id) : input.id },
    ],
  };
  const target = await users.findOne(targetFilter);
  if (!target) throw new AppError("User not found.", 404);
  if (input.status === "blocked" && input.id === getAuthenticatedUserId(request)) {
    throw new AppError("You cannot block your own account.", 409);
  }
  if (target.role === "admin" && input.status === "blocked") {
    const activeAdmins = await users.countDocuments({ role: "admin", status: { $ne: "blocked" } });
    if (activeAdmins <= 1) throw new AppError("The last active administrator cannot be blocked.", 409);
  }
  await users.updateOne(targetFilter, { $set: { status: input.status } });
  sendResponse(response, 200, { id: input.id, status: input.status }, "Account status updated.");
}));

router.get("/products", verifyToken, verifyAdmin, asyncHandler(async (_request, response) => {
  const database = await getDatabase();
  const products = await database.collection<ProductDocument>("products").find()
    .sort({ createdAt: -1 }).toArray();
  const sellerIds = [...new Set(products.map((product) => product.sellerId))];
  const sellers = sellerIds.length
    ? await database.collection<UserDocument>("users").find({
      $or: [{ id: { $in: sellerIds } }, { _id: { $in: sellerIds } }],
    }).toArray()
    : [];
  const sellerById = new Map(sellers.map((seller) => [seller.id ?? seller._id.toString(), seller]));
  sendResponse(response, 200, {
    items: products.map((product) => toPublicProduct(product, sellerById.get(product.sellerId))),
  });
}));

router.get("/orders", verifyToken, verifyAdmin, asyncHandler(async (_request, response) => {
  const orders = await (await getDatabase()).collection<OrderDocument>("orders")
    .find().sort({ createdAt: -1 }).toArray();
  sendResponse(response, 200, { items: orders.map((order) => toPublicOrder(order)) });
}));

router.get("/payments", verifyToken, verifyAdmin, asyncHandler(async (_request, response) => {
  const orders = await (await getDatabase()).collection<OrderDocument>("orders")
    .find().sort({ createdAt: -1 }).toArray();
  sendResponse(response, 200, { items: orders.map((order) => toPublicOrder(order)) });
}));

router.get("/contact", verifyToken, verifyAdmin, asyncHandler(async (_request, response) => {
  const messages = await (await getDatabase()).collection("contactMessages")
    .find().sort({ createdAt: -1 }).limit(200).toArray();
  sendResponse(response, 200, {
    items: messages.map(({ _id, name, email, message, status, createdAt }) => ({
      _id: _id.toString(),
      name,
      email,
      message,
      status,
      createdAt,
    })),
  });
}));

export default router;
