import { Router } from "express";
import multer from "multer";
import { ObjectId } from "mongodb";
import { z } from "zod";
import { getDatabase } from "../config/db";
import { verifyProductOwner } from "../middleware/ownership";
import { verifyBuyer, verifySeller } from "../middleware/verifyRole";
import { verifyToken } from "../middleware/verifyToken";
import type { OrderDocument, ProductDocument, UserDocument } from "../types";
import { asyncHandler } from "../utils/asyncHandler";
import { AppError } from "../utils/AppError";
import { findStoredFile, openStoredFile, storeFile } from "../utils/mongoFileStorage";
import { uploadImageToImgbb } from "../utils/imgbb";
import { getAuthenticatedUserId } from "../utils/requestUser";
import { sendResponse } from "../utils/sendResponse";
import { parseInput } from "../utils/validation";
import { toPublicProduct } from "../utils/publicProduct";

const router = Router();
const upload = multer({
  storage: multer.memoryStorage(),
  limits: { fileSize: 100 * 1024 * 1024, files: 7 },
});
const productInput = z.object({
  name: z.string().trim().min(2).max(120),
  category: z.string().trim().min(2).max(80),
  shortDescription: z.string().trim().min(5).max(250),
  fullDescription: z.string().trim().max(10000).default(""),
  price: z.coerce.number().positive().max(100000),
  discountPrice: z.preprocess(
    (value) => value === "" ? undefined : value,
    z.coerce.number().positive().max(100000).optional(),
  ),
  tags: z.array(z.string().trim().min(1).max(40)).max(10).default([]),
  licenseType: z.enum(["personal", "commercial"]),
  livePreviewUrl: z.union([z.string().url(), z.literal("")]).optional(),
});

function isUploadedFiles(files: unknown): files is Record<string, Express.Multer.File[]> {
  return typeof files === "object" && files !== null && !Array.isArray(files);
}

function normalizeLicense(value: FormDataEntryValue | undefined) {
  if (value === "Personal Use") return "personal";
  if (value === "Commercial Use") return "commercial";
  return value;
}

router.get("/", asyncHandler(async (request, response) => {
  const pageInput = Number(request.query.page ?? 1);
  const limitInput = Number(request.query.limit ?? 12);
  if (!Number.isInteger(pageInput) || pageInput < 1 || !Number.isInteger(limitInput) || limitInput < 1) {
    throw new AppError("Page and limit must be positive integers.", 400);
  }
  const limit = Math.min(limitInput, 50);
  const search = typeof request.query.search === "string" ? request.query.search.trim() : "";
  const category = typeof request.query.category === "string" ? request.query.category.trim() : "";
  const sellerId = typeof request.query.sellerId === "string" ? request.query.sellerId.trim() : "";
  const fileType = typeof request.query.fileType === "string" ? request.query.fileType.trim() : "";
  const minPrice = request.query.minPrice === undefined ? undefined : Number(request.query.minPrice);
  const maxPrice = request.query.maxPrice === undefined ? undefined : Number(request.query.maxPrice);
  const minRating = request.query.minRating === undefined ? undefined : Number(request.query.minRating);
  if ((minPrice !== undefined && (!Number.isFinite(minPrice) || minPrice < 0))
    || (maxPrice !== undefined && (!Number.isFinite(maxPrice) || maxPrice < 0))
    || (minPrice !== undefined && maxPrice !== undefined && minPrice > maxPrice)
    || (minRating !== undefined && (!Number.isFinite(minRating) || minRating < 0 || minRating > 5))) {
    throw new AppError("Product filters are invalid.", 400);
  }
  if (fileType.length > 50) throw new AppError("File type filter is too long.", 400);
  if (sellerId.length > 120) throw new AppError("Seller ID is invalid.", 400);

  const filter: Record<string, unknown> = { status: "approved" };
  if (category) filter.category = category;
  if (sellerId) filter.sellerId = sellerId;
  if (search) filter.$text = { $search: search };
  if (fileType) filter.fileType = new RegExp(`^${fileType.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")}$`, "i");
  if (minRating !== undefined) filter.averageRating = { $gte: minRating };
  if (minPrice !== undefined || maxPrice !== undefined) {
    filter.price = {
      ...(minPrice !== undefined ? { $gte: minPrice } : {}),
      ...(maxPrice !== undefined ? { $lte: maxPrice } : {}),
    };
  }

  const sortName = typeof request.query.sort === "string" ? request.query.sort : "recent";
  const sortOptions: Record<string, Record<string, 1 | -1>> = {
    recent: { createdAt: -1 },
    low: { price: 1 },
    high: { price: -1 },
    sales: { totalSales: -1, createdAt: -1 },
  };
  const sort = sortOptions[sortName];
  if (!sort) throw new AppError("Sort option is not supported.", 400);

  const products = (await getDatabase()).collection<ProductDocument>("products");
  const [total, requestedItems] = await Promise.all([
    products.countDocuments(filter),
    products.find(filter).sort(sort).skip((pageInput - 1) * limit).limit(limit).toArray(),
  ]);
  const totalPages = Math.ceil(total / limit);
  const page = Math.min(pageInput, Math.max(totalPages, 1));
  const items = page === pageInput
    ? requestedItems
    : await products.find(filter).sort(sort).skip((page - 1) * limit).limit(limit).toArray();
  const sellerIds = [...new Set(items.map((product) => product.sellerId))];
  const sellers = await (await getDatabase()).collection<UserDocument>("users").find({
    $or: [{ id: { $in: sellerIds } }, { _id: { $in: sellerIds } }],
  }).toArray();
  const sellerById = new Map(sellers.map((seller) => [
    seller.id ?? seller._id.toString(),
    seller,
  ]));
  sendResponse(response, 200, {
    products: items.map((item) => toPublicProduct(item, sellerById.get(item.sellerId))),
    page,
    limit,
    total,
    totalPages,
    pageSize: limit,
  });
}));

router.get("/:id/download", verifyToken, verifyBuyer, asyncHandler(async (request, response, next) => {
  const productId = request.params.id;
  if (typeof productId !== "string" || !ObjectId.isValid(productId)) {
    throw new AppError("Product not found.", 404);
  }
  const buyerId = getAuthenticatedUserId(request);
  const order = await (await getDatabase()).collection<OrderDocument>("orders").findOne({
    buyerId,
    paymentStatus: "paid",
    "items.productId": productId,
  });
  const item = order?.items.find((orderItem) => orderItem.productId === productId);
  if (!item) throw new AppError("A completed purchase is required to download this product.", 403);
  const file = await findStoredFile(item.fileKey, "private");
  if (!file) throw new AppError("The purchased file is no longer available.", 404);
  const contentType = file.metadata?.contentType;
  response.setHeader("Content-Type", typeof contentType === "string" ? contentType : "application/octet-stream");
  response.setHeader("Content-Length", file.length);
  response.setHeader("Content-Disposition", `attachment; filename*=UTF-8''${encodeURIComponent(file.filename)}`);
  const stream = await openStoredFile(item.fileKey);
  stream.on("error", (error) => {
    if (response.headersSent) response.destroy(error);
    else next(error);
  });
  stream.pipe(response);
}));

router.get("/:id", asyncHandler(async (request, response) => {
  const productId = request.params.id;
  if (typeof productId !== "string" || !ObjectId.isValid(productId)) {
    throw new AppError("Product not found.", 404);
  }
  const product = await (await getDatabase()).collection<ProductDocument>("products").findOne({
    _id: new ObjectId(productId),
    status: "approved",
  });
  if (!product) throw new AppError("Product not found.", 404);
  const seller = await (await getDatabase()).collection<UserDocument>("users").findOne({
    $or: [{ id: product.sellerId }, { _id: product.sellerId }],
  });
  sendResponse(response, 200, {
    product: toPublicProduct(product, seller),
  });
}));

router.post(
  "/",
  verifyToken,
  verifySeller,
  upload.fields([{ name: "thumbnail", maxCount: 1 }, { name: "digitalFile", maxCount: 1 }, { name: "previewImages", maxCount: 5 }]),
  asyncHandler(async (request, response) => {
    const files = isUploadedFiles(request.files) ? request.files : {};
    const thumbnail = files.thumbnail?.[0];
    const digitalFile = files.digitalFile?.[0];
    const previewFiles = files.previewImages ?? [];
    if (!thumbnail || !digitalFile) {
      throw new AppError("A thumbnail and a digital product file are required.", 400);
    }
    if (!thumbnail.mimetype.startsWith("image/")) {
      throw new AppError("Thumbnail must be an image.", 400);
    }
    if (thumbnail.size > 5 * 1024 * 1024) {
      throw new AppError("Thumbnail images must be 5 MB or smaller.", 413);
    }
    if (previewFiles.some((file) => !file.mimetype.startsWith("image/"))) {
      throw new AppError("Preview files must be images.", 400);
    }
    if (previewFiles.some((file) => file.size > 5 * 1024 * 1024)) {
      throw new AppError("Preview images must be 5 MB or smaller.", 413);
    }

    const input = parseInput(productInput, {
      ...request.body,
      tags: typeof request.body.tags === "string"
        ? request.body.tags.split(",").map((tag: string) => tag.trim()).filter(Boolean)
        : [],
      licenseType: normalizeLicense(request.body.licenseType),
    });
    if (input.discountPrice !== undefined && input.discountPrice >= input.price) {
      throw new AppError("Discount price must be lower than the original price.", 400);
    }
    const database = await getDatabase();
    const category = await database.collection("categories").findOne({
      name: { $regex: `^${input.category.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")}$`, $options: "i" },
      isActive: true,
    });
    if (!category) throw new AppError("Select an active marketplace category.", 400);

    const thumbnailUrl = await uploadImageToImgbb(thumbnail.buffer, thumbnail.originalname);
    const previewImageUrls = await Promise.all(previewFiles.map((file) => uploadImageToImgbb(file.buffer, file.originalname)));
    const fileId = await storeFile(digitalFile.buffer, digitalFile.originalname, digitalFile.mimetype, "private");

    const timestamp = new Date();
    const product: Omit<ProductDocument, "_id"> = {
      name: input.name,
      category: String(category.name),
      shortDescription: input.shortDescription,
      fullDescription: input.fullDescription,
      thumbnail: thumbnailUrl,
      previewImages: [thumbnailUrl, ...previewImageUrls],
      fileKey: fileId,
      fileName: digitalFile.originalname,
      price: input.price,
      fileType: digitalFile.originalname.split(".").pop()?.toLowerCase()
        || digitalFile.mimetype.split("/").pop()?.toLowerCase()
        || "file",
      fileSize: digitalFile.size,
      tags: input.tags,
      ...(input.discountPrice !== undefined ? { discountPrice: input.discountPrice } : {}),
      licenseType: input.licenseType,
      ...(input.livePreviewUrl ? { livePreviewUrl: input.livePreviewUrl } : {}),
      status: "pending",
      sellerId: getAuthenticatedUserId(request),
      totalSales: 0,
      averageRating: 0,
      reviewCount: 0,
      createdAt: timestamp,
      updatedAt: timestamp,
    };
    const _id = new ObjectId();
    await database.collection<ProductDocument>("products").insertOne({ ...product, _id });
    sendResponse(response, 201, { product: { ...product, _id } }, "Product submitted for review.");
  }),
);

router.patch("/:id", verifyToken, asyncHandler(async (request, response) => {
  const productId = request.params.id;
  if (typeof productId !== "string" || !ObjectId.isValid(productId)) {
    throw new AppError("Product not found.", 404);
  }
  const user = request.user;
  if (!user) throw new AppError("Authentication is required.", 401);
  const database = await getDatabase();
  const productCollection = database.collection<ProductDocument>("products");
  if (user.role === "admin") {
    const { status, rejectionReason } = parseInput(z.object({
      status: z.enum(["approved", "rejected", "archived"]),
      rejectionReason: z.string().trim().max(500).optional(),
    }), request.body);
    if (status === "rejected" && !rejectionReason) {
      throw new AppError("A rejection reason is required.", 400);
    }
    const result = await productCollection.findOneAndUpdate(
      { _id: new ObjectId(productId) },
      {
        $set: {
          status,
          updatedAt: new Date(),
          ...(status === "rejected" ? { rejectionReason } : {}),
        },
        ...(status === "rejected" ? {} : { $unset: { rejectionReason: "" } }),
      },
      { returnDocument: "after" },
    );
    if (!result) throw new AppError("Product not found.", 404);
    sendResponse(response, 200, { product: toPublicProduct(result) }, `Product ${status}.`);
    return;
  }
  if (user.role !== "seller") throw new AppError("Seller or admin access is required.", 403);
  const sellerId = getAuthenticatedUserId(request);
  const existing = await productCollection.findOne({ _id: new ObjectId(productId) });
  if (!existing) throw new AppError("Product not found.", 404);
  if (existing.sellerId !== sellerId) throw new AppError("You can only manage your own products.", 403);
  const input = parseInput(productInput.partial(), request.body);
  if (Object.keys(input).length === 0) throw new AppError("Provide at least one product field to update.", 400);
  const nextPrice = input.price ?? existing.price;
  const nextDiscountPrice = input.discountPrice ?? existing.discountPrice;
  if (nextDiscountPrice !== undefined && nextDiscountPrice >= nextPrice) {
    throw new AppError("Discount price must be lower than the original price.", 400);
  }
  if (input.category) {
    const category = await database.collection("categories").findOne({
      name: { $regex: `^${input.category.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")}$`, $options: "i" },
      isActive: true,
    });
    if (!category) throw new AppError("Select an active marketplace category.", 400);
  }
  const result = await productCollection.findOneAndUpdate(
    { _id: new ObjectId(productId), sellerId },
    { $set: { ...input, status: "pending", updatedAt: new Date() } },
    { returnDocument: "after" },
  );
  if (!result) throw new AppError("Product not found.", 404);
  sendResponse(response, 200, { product: toPublicProduct(result) }, "Product updated and submitted for review.");
}));

router.delete(
  "/:id",
  verifyToken,
  verifySeller,
  verifyProductOwner,
  asyncHandler(async (request, response) => {
    const productId = request.params.id;
    if (typeof productId !== "string" || !ObjectId.isValid(productId)) {
      throw new AppError("Product not found.", 404);
    }
    await (await getDatabase()).collection<ProductDocument>("products").updateOne(
      { _id: new ObjectId(productId), sellerId: getAuthenticatedUserId(request) },
      { $set: { status: "archived", updatedAt: new Date() } },
    );
    sendResponse(response, 200, { archived: true }, "Product archived.");
  }),
);

export default router;
