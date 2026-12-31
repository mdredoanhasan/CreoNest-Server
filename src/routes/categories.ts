import { Router } from "express";
import { ObjectId } from "mongodb";
import { z } from "zod";
import { getDatabase } from "../config/db";
import { verifyAdmin } from "../middleware/verifyRole";
import { verifyToken } from "../middleware/verifyToken";
import type { CategoryDocument, ProductDocument } from "../types";
import { asyncHandler } from "../utils/asyncHandler";
import { AppError } from "../utils/AppError";
import { sendResponse } from "../utils/sendResponse";
import { parseInput } from "../utils/validation";

const router = Router();
const categorySchema = z.object({
  name: z.string().trim().min(2).max(80),
  description: z.string().trim().max(500).optional(),
  image: z.union([z.string().url(), z.literal("")]).optional(),
});

router.get("/", asyncHandler(async (_request, response) => {
  const database = await getDatabase();
  const [categories, productSummaries] = await Promise.all([
    database.collection<CategoryDocument>("categories")
      .find({ isActive: true }).sort({ name: 1 }).toArray(),
    database.collection<ProductDocument>("products").aggregate<{
      _id: string;
      count: number;
      thumbnail?: string;
    }>([
      { $match: { status: "approved" } },
      { $sort: { category: 1, totalSales: -1 } },
      {
        $group: {
          _id: "$category",
          count: { $sum: 1 },
          thumbnail: { $first: "$thumbnail" },
        },
      },
    ]).toArray(),
  ]);
  const summaryByCategory = new Map(productSummaries.map((summary) => [summary._id, summary]));
  const enriched = categories.map((category) => {
    const summary = summaryByCategory.get(category.name);
    return {
      ...category,
      thumbnail: category.image ?? summary?.thumbnail
        ?? "https://images.unsplash.com/photo-1550745165-9bc0b252726f?auto=format&fit=crop&w=800&q=80",
      count: summary?.count ?? 0,
    };
  });
  sendResponse(response, 200, { categories: enriched });
}));

router.post("/", verifyToken, verifyAdmin, asyncHandler(async (request, response) => {
  const input = parseInput(categorySchema, request.body);
  const slug = input.name.toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-|-$/g, "");
  const timestamp = new Date();
  const category: Omit<CategoryDocument, "_id"> = {
    name: input.name,
    slug,
    ...(input.description ? { description: input.description } : {}),
    ...(input.image ? { image: input.image } : {}),
    isActive: true,
    createdAt: timestamp,
  };
  const _id = new ObjectId();
  await (await getDatabase()).collection<CategoryDocument>("categories").insertOne({ ...category, _id });
  sendResponse(response, 201, { category: { ...category, _id } }, "Category created.");
}));

router.patch("/:id", verifyToken, verifyAdmin, asyncHandler(async (request, response) => {
  const categoryId = request.params.id;
  if (typeof categoryId !== "string" || !ObjectId.isValid(categoryId)) {
    throw new AppError("Category not found.", 404);
  }
  const input = parseInput(categorySchema.partial().extend({ isActive: z.boolean().optional() }), request.body);
  if (Object.keys(input).length === 0) throw new AppError("Provide category fields to update.", 400);
  const changes = {
    ...input,
    ...(input.name ? { slug: input.name.toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-|-$/g, "") } : {}),
  };
  const result = await (await getDatabase()).collection<CategoryDocument>("categories").findOneAndUpdate(
    { _id: new ObjectId(categoryId) },
    { $set: changes },
    { returnDocument: "after" },
  );
  if (!result) throw new AppError("Category not found.", 404);
  sendResponse(response, 200, { category: result }, "Category updated.");
}));

export default router;
