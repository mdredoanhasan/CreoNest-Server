import { Router } from "express";
import { ObjectId } from "mongodb";
import { z } from "zod";
import { getDatabase } from "../config/db";
import { verifyBuyer } from "../middleware/verifyRole";
import { verifyToken } from "../middleware/verifyToken";
import type { ProductDocument, UserDocument } from "../types";
import { asyncHandler } from "../utils/asyncHandler";
import { AppError } from "../utils/AppError";
import { getAuthenticatedUser, getAuthenticatedUserId } from "../utils/requestUser";
import { toPublicProduct } from "../utils/publicProduct";
import { sendResponse } from "../utils/sendResponse";
import { parseInput } from "../utils/validation";

const router = Router();

function userFilter(user: UserDocument) {
  const userId = user.id ?? user._id.toString();
  return { $or: [{ id: userId }, { _id: user._id }] };
}

router.get("/", verifyToken, verifyBuyer, asyncHandler(async (request, response) => {
  const database = await getDatabase();
  const user = await database.collection<UserDocument>("users").findOne(userFilter(getAuthenticatedUser(request)));
  if (!user) throw new AppError("Account was not found.", 404);
  const ids = (user.cart ?? []).filter(ObjectId.isValid).map((id) => new ObjectId(id));
  const products = ids.length
    ? await database.collection<ProductDocument>("products").find({
      _id: { $in: ids },
      status: "approved",
    }).toArray()
    : [];
  const productById = new Map(products.map((product) => [product._id.toString(), product]));
  const sellerIds = [...new Set(products.map((product) => product.sellerId))];
  const sellers = sellerIds.length
    ? await database.collection<UserDocument>("users").find({
      $or: [{ id: { $in: sellerIds } }, { _id: { $in: sellerIds } }],
    }).toArray()
    : [];
  const sellerById = new Map(sellers.map((seller) => [seller.id ?? seller._id.toString(), seller]));
  const items = (user.cart ?? []).flatMap((productId) => {
    const product = productById.get(productId);
    if (!product) return [];
    return [{
      productId,
      product: toPublicProduct(product, sellerById.get(product.sellerId)),
    }];
  });
  sendResponse(response, 200, { items });
}));

router.post("/", verifyToken, verifyBuyer, asyncHandler(async (request, response) => {
  const { productId } = parseInput(z.object({ productId: z.string().refine(ObjectId.isValid) }), request.body);
  const database = await getDatabase();
  const product = await database.collection<ProductDocument>("products").findOne({
    _id: new ObjectId(productId),
    status: "approved",
  });
  if (!product || !product.fileKey) throw new AppError("Product is not available for purchase.", 404);
  const user = getAuthenticatedUser(request);
  const userId = getAuthenticatedUserId(request);
  if (product.sellerId === userId) throw new AppError("You cannot add your own product to the cart.", 400);
  await database.collection<UserDocument>("users").updateOne(
    userFilter(user),
    { $addToSet: { cart: productId } },
  );
  sendResponse(response, 200, { productId }, "Product added to cart.");
}));

router.delete("/", verifyToken, verifyBuyer, asyncHandler(async (request, response) => {
  const productId = request.query.productId;
  if (typeof productId !== "string" || !ObjectId.isValid(productId)) {
    throw new AppError("A valid productId is required.", 400);
  }
  await (await getDatabase()).collection<UserDocument>("users").updateOne(
    userFilter(getAuthenticatedUser(request)),
    { $pull: { cart: productId } },
  );
  sendResponse(response, 200, { productId }, "Product removed from cart.");
}));

export default router;
