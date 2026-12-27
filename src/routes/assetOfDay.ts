import { Router } from "express";
import { getDatabase } from "../config/db";
import type { ProductDocument, UserDocument } from "../types";
import { asyncHandler } from "../utils/asyncHandler";
import { sendResponse } from "../utils/sendResponse";
import { toPublicProduct } from "../utils/publicProduct";

const router = Router();

router.get("/", asyncHandler(async (_request, response) => {
  const database = await getDatabase();
  const products = database.collection<ProductDocument>("products");
  const total = await products.countDocuments({ status: "approved" });
  if (!total) {
    sendResponse(response, 200, { asset: null });
    return;
  }
  const dayNumber = Math.floor(Date.now() / 86_400_000);
  const product = await products.find({ status: "approved" })
    .sort({ totalSales: -1, createdAt: -1, _id: 1 })
    .skip(dayNumber % total)
    .limit(1)
    .next();
  if (!product) {
    sendResponse(response, 200, { asset: null });
    return;
  }
  const seller = await database.collection<UserDocument>("users").findOne({
    $or: [{ id: product.sellerId }, { _id: product.sellerId }],
  });
  sendResponse(response, 200, {
    asset: toPublicProduct(product, seller),
    date: new Date().toISOString().slice(0, 10),
  });
}));

export default router;
