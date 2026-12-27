import { Router } from "express";
import { getDatabase } from "../config/db";
import type { ProductDocument } from "../types";
import { asyncHandler } from "../utils/asyncHandler";
import { sendResponse } from "../utils/sendResponse";

const router = Router();

router.get("/", asyncHandler(async (_request, response) => {
  const database = await getDatabase();
  const [assetCount, creatorCount] = await Promise.all([
    database.collection<ProductDocument>("products").countDocuments({ status: "approved" }),
    database.collection<ProductDocument>("products").distinct("sellerId", { status: "approved" }),
  ]);
  sendResponse(response, 200, { assetCount, creatorCount: creatorCount.length });
}));

export default router;
