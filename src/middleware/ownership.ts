import { ObjectId } from "mongodb";
import type { RequestHandler } from "express";
import { getDatabase } from "../config/db";
import { AppError } from "../utils/AppError";
import { asyncHandler } from "../utils/asyncHandler";
import type { OrderDocument, ProductDocument, ReviewDocument } from "../types";

function getUserId(request: Parameters<RequestHandler>[0]) {
  if (!request.user) throw new AppError("Authentication is required.", 401);
  return request.user.id ?? request.user._id.toString();
}

function getRouteParam(value: string | string[] | undefined) {
  return typeof value === "string" ? value : undefined;
}

export const verifyProductOwner: RequestHandler = asyncHandler(async (request, _response, next) => {
  const productId = getRouteParam(request.params.id);
  if (!productId || !ObjectId.isValid(productId)) throw new AppError("Product not found.", 404);
  const product = await (await getDatabase()).collection<ProductDocument>("products").findOne({
    _id: new ObjectId(productId),
  });
  if (!product) throw new AppError("Product not found.", 404);
  if (product.sellerId !== getUserId(request)) throw new AppError("You can only manage your own products.", 403);
  next();
});

export const verifyOrderOwner: RequestHandler = asyncHandler(async (request, _response, next) => {
  const orderId = getRouteParam(request.params.id) ?? getRouteParam(request.params.orderId);
  if (!orderId || !ObjectId.isValid(orderId)) throw new AppError("Order not found.", 404);
  const order = await (await getDatabase()).collection<OrderDocument>("orders").findOne({
    _id: new ObjectId(orderId),
  });
  if (!order) throw new AppError("Order not found.", 404);
  if (order.buyerId !== getUserId(request)) throw new AppError("You can only access your own orders.", 403);
  next();
});

export const verifyReviewOwner: RequestHandler = asyncHandler(async (request, _response, next) => {
  const reviewId = getRouteParam(request.params.id);
  if (!reviewId || !ObjectId.isValid(reviewId)) throw new AppError("Review not found.", 404);
  const review = await (await getDatabase()).collection<ReviewDocument>("reviews").findOne({
    _id: new ObjectId(reviewId),
  });
  if (!review) throw new AppError("Review not found.", 404);
  if (review.buyerId !== getUserId(request)) throw new AppError("You can only manage your own reviews.", 403);
  next();
});
