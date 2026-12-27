import { Router } from "express";
import { MongoServerError, ObjectId } from "mongodb";
import { z } from "zod";
import { getDatabase } from "../config/db";
import { verifyReviewOwner } from "../middleware/ownership";
import { verifyAdmin, verifyBuyer } from "../middleware/verifyRole";
import { verifyToken } from "../middleware/verifyToken";
import type { EditorialNoteDocument, ProductDocument, ReviewDocument, UserDocument } from "../types";
import { asyncHandler } from "../utils/asyncHandler";
import { AppError } from "../utils/AppError";
import { getAuthenticatedUser, getAuthenticatedUserId } from "../utils/requestUser";
import { sendResponse } from "../utils/sendResponse";
import { parseInput } from "../utils/validation";

const router = Router();
export const adminReviewsRouter = Router();

async function updateProductRating(productId: string) {
  const database = await getDatabase();
  const reviews = await database.collection<ReviewDocument>("reviews")
    .find({ productId, status: "published" }, { projection: { rating: 1 } }).toArray();
  const averageRating = reviews.length
    ? Number((reviews.reduce((sum, review) => sum + review.rating, 0) / reviews.length).toFixed(2))
    : 0;
  await database.collection<ProductDocument>("products").updateOne(
    { _id: new ObjectId(productId) },
    { $set: { averageRating, reviewCount: reviews.length } },
  );
}

export async function populateReviews(reviews: ReviewDocument[]) {
  const database = await getDatabase();
  const productIds = [...new Set(reviews.map((review) => review.productId).filter(ObjectId.isValid))]
    .map((id) => new ObjectId(id));
  const userIds = [...new Set(reviews.map((review) => review.buyerId))];
  const [products, users] = await Promise.all([
    productIds.length
      ? database.collection<ProductDocument>("products").find({ _id: { $in: productIds } }).toArray()
      : [],
    userIds.length
      ? database.collection<UserDocument>("users").find({
        $or: [{ id: { $in: userIds } }, { _id: { $in: userIds } }],
      }).toArray()
      : [],
  ]);
  const productById = new Map(products.map((product) => [product._id.toString(), product.name]));
  const userById = new Map(users.map((user) => [user.id ?? user._id.toString(), user.name]));
  return reviews.map((review) => ({
    _id: review._id.toString(),
    productId: review.productId,
    productName: productById.get(review.productId) ?? "Deleted product",
    userId: review.buyerId,
    userName: userById.get(review.buyerId) ?? review.reviewerName,
    rating: review.rating,
    comment: review.comment,
    status: review.status,
    ...(review.moderationReason ? { moderationReason: review.moderationReason } : {}),
    createdAt: review.createdAt,
  }));
}

router.get(
  "/",
  (request, response, next) => request.query.scope === "mine" ? verifyToken(request, response, next) : next(),
  asyncHandler(async (request, response) => {
    const database = await getDatabase();
    const productId = request.query.productId;
    const scope = request.query.scope;
    const source = request.query.source;
    const limitInput = Number(request.query.limit ?? 20);
    if (!Number.isInteger(limitInput) || limitInput < 1) throw new AppError("Limit must be a positive integer.", 400);
    const limit = Math.min(limitInput, 50);

    if (source === "editorial") {
      if (productId !== undefined || scope !== undefined) {
        throw new AppError("Editorial notes do not support product or user scopes.", 400);
      }
      const notes = await database.collection<EditorialNoteDocument>("editorialReviews")
        .find({ published: true }).sort({ createdAt: -1 }).limit(limit).toArray();
      const productIds = [...new Set(notes.map((note) => note.productId).filter(ObjectId.isValid))]
        .map((id) => new ObjectId(id));
      const products = productIds.length
        ? await database.collection<ProductDocument>("products")
          .find({ _id: { $in: productIds } }, { projection: { name: 1, thumbnail: 1 } }).toArray()
        : [];
      const productById = new Map(products.map((product) => [
        product._id.toString(),
        { name: product.name, thumbnail: product.thumbnail },
      ]));
      sendResponse(response, 200, {
        reviews: notes.map((note) => ({
          _id: note._id.toString(),
          productId: note.productId,
          productName: productById.get(note.productId)?.name ?? "PixelMart Studio pick",
          thumbnail: productById.get(note.productId)?.thumbnail,
          userName: note.author,
          comment: note.comment,
          source: "editorial",
          createdAt: note.createdAt,
        })),
      });
      return;
    }
    if (source !== undefined) throw new AppError("Review source is not supported.", 400);

    const filter: Record<string, unknown> = { status: "published" };
    if (typeof productId === "string") {
      if (!ObjectId.isValid(productId)) throw new AppError("Product ID is invalid.", 400);
      filter.productId = productId;
    }

    if (scope === "mine") {
      const user = getAuthenticatedUser(request);
      if (user.role === "buyer") {
        filter.buyerId = getAuthenticatedUserId(request);
      } else if (user.role === "seller") {
        const products = await database.collection<ProductDocument>("products")
          .find({ sellerId: getAuthenticatedUserId(request) }, { projection: { _id: 1 } }).toArray();
        filter.productId = { $in: products.map((product) => product._id.toString()) };
      } else if (user.role !== "admin") {
        throw new AppError("Access to reviews is not allowed.", 403);
      }
    } else if (scope !== undefined) {
      throw new AppError("Review scope is not supported.", 400);
    }
    const reviews = await database.collection<ReviewDocument>("reviews")
      .find(filter).sort({ createdAt: -1 }).limit(limit).toArray();
    sendResponse(response, 200, { reviews: await populateReviews(reviews) });
  }),
);

router.post("/", verifyToken, verifyBuyer, asyncHandler(async (request, response) => {
  const input = parseInput(z.object({
    productId: z.string().refine(ObjectId.isValid),
    rating: z.coerce.number().int().min(1).max(5),
    comment: z.string().trim().min(3).max(2000),
  }), request.body);
  const database = await getDatabase();
  const buyerId = getAuthenticatedUserId(request);
  const product = await database.collection<ProductDocument>("products").findOne({
    _id: new ObjectId(input.productId),
    status: "approved",
  });
  if (!product) throw new AppError("Product not found.", 404);
  const purchase = await database.collection("orders").findOne({
    buyerId,
    paymentStatus: "paid",
    "items.productId": input.productId,
  });
  if (!purchase) throw new AppError("Only verified buyers can review a product.", 403);
  const user = getAuthenticatedUser(request);
  const review: ReviewDocument = {
    _id: new ObjectId(),
    productId: input.productId,
    buyerId,
    reviewerName: user.name,
    rating: input.rating,
    comment: input.comment,
    status: "published",
    createdAt: new Date(),
    updatedAt: new Date(),
  };
  try {
    await database.collection<ReviewDocument>("reviews").insertOne(review);
  } catch (error) {
    if (error instanceof MongoServerError && error.code === 11000) {
      throw new AppError("You have already reviewed this product.", 409);
    }
    throw error;
  }
  await updateProductRating(input.productId);
  sendResponse(response, 201, { review: (await populateReviews([review]))[0] }, "Review published.");
}));

router.patch("/:id", verifyToken, verifyBuyer, verifyReviewOwner, asyncHandler(async (request, response) => {
  const input = parseInput(z.object({
    rating: z.coerce.number().int().min(1).max(5),
    comment: z.string().trim().min(3).max(2000),
  }), request.body);
  const reviewId = request.params.id;
  if (typeof reviewId !== "string" || !ObjectId.isValid(reviewId)) throw new AppError("Review not found.", 404);
  const database = await getDatabase();
  const review = await database.collection<ReviewDocument>("reviews").findOne({
    _id: new ObjectId(reviewId),
    buyerId: getAuthenticatedUserId(request),
    status: "published",
  });
  if (!review) throw new AppError("Review not found.", 404);
  await database.collection<ReviewDocument>("reviews").updateOne(
    { _id: review._id },
    { $set: { rating: input.rating, comment: input.comment, updatedAt: new Date() } },
  );
  await updateProductRating(review.productId);
  sendResponse(response, 200, { id: reviewId }, "Review updated.");
}));

router.delete("/:id", verifyToken, verifyBuyer, verifyReviewOwner, asyncHandler(async (request, response) => {
  const reviewId = request.params.id;
  if (typeof reviewId !== "string" || !ObjectId.isValid(reviewId)) throw new AppError("Review not found.", 404);
  const database = await getDatabase();
  const review = await database.collection<ReviewDocument>("reviews").findOne({ _id: new ObjectId(reviewId) });
  if (!review) throw new AppError("Review not found.", 404);
  await database.collection<ReviewDocument>("reviews").updateOne(
    { _id: review._id, buyerId: getAuthenticatedUserId(request) },
    { $set: { status: "removed", updatedAt: new Date() } },
  );
  await updateProductRating(review.productId);
  sendResponse(response, 200, { id: reviewId }, "Review removed.");
}));

adminReviewsRouter.get("/", verifyToken, verifyAdmin, asyncHandler(async (_request, response) => {
  const reviews = await (await getDatabase()).collection<ReviewDocument>("reviews")
    .find().sort({ createdAt: -1 }).toArray();
  sendResponse(response, 200, { items: await populateReviews(reviews) });
}));

adminReviewsRouter.patch("/", verifyToken, verifyAdmin, asyncHandler(async (request, response) => {
  const input = parseInput(z.object({
    id: z.string().refine(ObjectId.isValid),
    status: z.literal("removed"),
    reason: z.string().trim().min(3).max(500),
  }), request.body);
  const database = await getDatabase();
  const reviewId = new ObjectId(input.id);
  const review = await database.collection<ReviewDocument>("reviews").findOne({ _id: reviewId });
  if (!review) throw new AppError("Review not found.", 404);
  await database.collection<ReviewDocument>("reviews").updateOne(
    { _id: reviewId },
    { $set: { status: input.status, moderationReason: input.reason, updatedAt: new Date() } },
  );
  await updateProductRating(review.productId);
  sendResponse(response, 200, { id: input.id, status: input.status }, "Review removed.");
}));

export default router;
