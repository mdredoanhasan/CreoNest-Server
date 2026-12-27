import { Router } from "express";
import { ObjectId } from "mongodb";
import { z } from "zod";
import { getDatabase } from "../config/db";
import { verifyToken } from "../middleware/verifyToken";
import type { ProductDocument, UserDocument } from "../types";
import { asyncHandler } from "../utils/asyncHandler";
import { AppError } from "../utils/AppError";
import { getAuthenticatedUser } from "../utils/requestUser";
import { toPublicProduct } from "../utils/publicProduct";
import { sendResponse } from "../utils/sendResponse";
import { parseInput } from "../utils/validation";

const router = Router();

function userFilter(user: UserDocument) {
  return { $or: [{ id: user.id }, { _id: user._id }] };
}

router.get("/", verifyToken, asyncHandler(async (request, response) => {
  const database = await getDatabase();
  const user = await database.collection<UserDocument>("users").findOne(userFilter(getAuthenticatedUser(request)));
  if (!user) throw new AppError("Account was not found.", 404);
  const productId = request.query.productId;
  if (typeof productId === "string") {
    sendResponse(response, 200, { saved: (user.wishlist ?? []).includes(productId) });
    return;
  }
  const ids = (user.wishlist ?? []).filter(ObjectId.isValid).map((id) => new ObjectId(id));
  const products = ids.length
    ? await database.collection<ProductDocument>("products").find({
      _id: { $in: ids },
      status: "approved",
    }).toArray()
    : [];
  const sellers = products.length
    ? await database.collection<UserDocument>("users").find({
      $or: [
        { id: { $in: products.map((product) => product.sellerId) } },
        { _id: { $in: products.map((product) => product.sellerId) } },
      ],
    }).toArray()
    : [];
  const sellerById = new Map(sellers.map((seller) => [seller.id ?? seller._id.toString(), seller]));
  sendResponse(response, 200, {
    products: products.map((product) => toPublicProduct(product, sellerById.get(product.sellerId))),
  });
}));

router.post("/", verifyToken, asyncHandler(async (request, response) => {
  const { productId } = parseInput(z.object({ productId: z.string().refine(ObjectId.isValid) }), request.body);
  const database = await getDatabase();
  const product = await database.collection<ProductDocument>("products").findOne({
    _id: new ObjectId(productId),
    status: "approved",
  });
  if (!product) throw new AppError("Product not found.", 404);
  await database.collection<UserDocument>("users").updateOne(
    userFilter(getAuthenticatedUser(request)),
    { $addToSet: { wishlist: productId } },
  );
  sendResponse(response, 200, { productId }, "Product added to wishlist.");
}));

router.delete("/", verifyToken, asyncHandler(async (request, response) => {
  const productId = request.query.productId;
  if (typeof productId !== "string" || !ObjectId.isValid(productId)) {
    throw new AppError("A valid productId is required.", 400);
  }
  await (await getDatabase()).collection<UserDocument>("users").updateOne(
    userFilter(getAuthenticatedUser(request)),
    { $pull: { wishlist: productId } },
  );
  sendResponse(response, 200, { productId }, "Product removed from wishlist.");
}));

export default router;
