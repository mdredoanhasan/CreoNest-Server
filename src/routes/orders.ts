import { Router } from "express";
import { ObjectId } from "mongodb";
import Stripe from "stripe";
import { z } from "zod";
import { getDatabase } from "../config/db";
import { env } from "../config/env";
import { stripe } from "../config/stripe";
import { verifyOrderOwner } from "../middleware/ownership";
import { verifyBuyer } from "../middleware/verifyRole";
import { verifyToken } from "../middleware/verifyToken";
import type { OrderDocument, ProductDocument, UserDocument } from "../types";
import { asyncHandler } from "../utils/asyncHandler";
import { AppError } from "../utils/AppError";
import { fulfillPaidStripeSession } from "../utils/fulfillStripePayment";
import { getAuthenticatedUser, getAuthenticatedUserId } from "../utils/requestUser";
import { sendResponse } from "../utils/sendResponse";
import { parseInput } from "../utils/validation";

const router = Router();

function userFilter(user: UserDocument) {
  const userId = user.id ?? user._id.toString();
  return { $or: [{ id: userId }, { _id: user._id }] };
}

export function toPublicOrder(order: OrderDocument, options: { includeBuyerEmail?: boolean } = {}) {
  return {
    _id: order._id.toString(),
    ...(options.includeBuyerEmail === false ? {} : { buyerEmail: order.buyerEmail }),
    total: order.total,
    subtotal: order.subtotal,
    discount: order.discount,
    ...(order.couponCode ? { couponCode: order.couponCode } : {}),
    status: order.paymentStatus === "failed" || order.paymentStatus === "expired" ? "cancelled" : order.paymentStatus,
    paymentStatus: order.paymentStatus,
    ...(order.paymentGateway ? { paymentGateway: order.paymentGateway } : {}),
    ...(order.transactionId ? { transactionId: order.transactionId } : {}),
    ...(order.paymentValidatedAt ? { paymentValidatedAt: order.paymentValidatedAt } : {}),
    createdAt: order.createdAt,
    items: order.items.map(({ fileKey: _fileKey, ...item }) => item),
  };
}

router.get("/", verifyToken, verifyBuyer, asyncHandler(async (request, response) => {
  const orders = await (await getDatabase()).collection<OrderDocument>("orders")
    .find({ buyerId: getAuthenticatedUserId(request) }).sort({ createdAt: -1 }).toArray();
  sendResponse(response, 200, { orders: orders.map((order) => toPublicOrder(order)) });
}));

router.post("/validate-coupon", verifyToken, verifyBuyer, asyncHandler(async (request, response) => {
  const input = parseInput(z.object({ couponCode: z.string().trim().min(1).max(40) }), request.body);
  const database = await getDatabase();
  const userId = getAuthenticatedUserId(request);
  const user = await database.collection<UserDocument>("users").findOne(userFilter(getAuthenticatedUser(request)));
  if (!user) throw new AppError("Account was not found.", 404);
  const productIds = (user.cart ?? []).filter(ObjectId.isValid);
  if (productIds.length === 0) throw new AppError("Your cart is empty.", 400);
  const products = await database.collection<ProductDocument>("products").find({
    _id: { $in: productIds.map((id) => new ObjectId(id)) },
    status: "approved",
  }).toArray();
  if (products.length !== productIds.length) throw new AppError("One or more cart products are no longer available.", 409);

  const code = input.couponCode.toUpperCase();
  const couponOwner = await database.collection<UserDocument>("users").findOne({
    role: "admin",
    "coupons.code": code,
  });
  const coupon = couponOwner?.coupons?.find((entry) => entry.code === code);
  if (!coupon || coupon.expiresAt <= new Date() || coupon.usageCount >= coupon.usageLimit || coupon.usedBy.includes(userId)) {
    throw new AppError("Coupon is invalid, expired, or already used.", 400);
  }

  const subtotal = products.reduce((total, product) => total + (product.discountPrice ?? product.price), 0);
  const discount = Math.min(
    subtotal,
    Math.max(0, coupon.discountType === "percent" ? subtotal * coupon.amount / 100 : coupon.amount),
  );
  const total = Number((subtotal - discount).toFixed(2));
  if (total <= 0) throw new AppError("Order total must be greater than zero.", 400);
  sendResponse(response, 200, {
    couponCode: code,
    subtotal: Number(subtotal.toFixed(2)),
    discount: Number(discount.toFixed(2)),
    total,
  });
}));

router.post("/", verifyToken, verifyBuyer, asyncHandler(async (request, response) => {
  const input = parseInput(z.object({ couponCode: z.string().trim().max(40).optional() }), request.body);
  const database = await getDatabase();
  const user = await database.collection<UserDocument>("users").findOne(userFilter(getAuthenticatedUser(request)));
  if (!user) throw new AppError("Account was not found.", 404);
  const userId = getAuthenticatedUserId(request);
  const productIds = (user.cart ?? []).filter(ObjectId.isValid);
  if (productIds.length === 0) throw new AppError("Your cart is empty.", 400);

  const products = await database.collection<ProductDocument>("products").find({
    _id: { $in: productIds.map((id) => new ObjectId(id)) },
    status: "approved",
  }).toArray();
  if (products.length !== productIds.length) throw new AppError("One or more cart products are no longer available.", 409);
  if (products.some((product) => product.sellerId === userId || !product.fileKey)) {
    throw new AppError("Your cart contains a product that cannot be purchased.", 409);
  }

  const items = products.map((product) => ({
    productId: product._id.toString(),
    sellerId: product.sellerId,
    name: product.name,
    thumbnail: product.thumbnail,
    price: product.discountPrice ?? product.price,
    fileKey: product.fileKey,
    fileName: product.fileName ?? product.name,
    fileType: product.fileType,
  }));
  const subtotal = items.reduce((total, item) => total + item.price, 0);
  let discount = 0;
  if (input.couponCode) {
    const couponOwner = await database.collection<UserDocument>("users").findOne({
      role: "admin",
      "coupons.code": input.couponCode.toUpperCase(),
    });
    const coupon = couponOwner?.coupons?.find((entry) => entry.code === input.couponCode?.toUpperCase());
    if (!coupon || coupon.expiresAt <= new Date() || coupon.usageCount >= coupon.usageLimit
      || coupon.usedBy.includes(userId)) {
      throw new AppError("Coupon is invalid, expired, or already used.", 400);
    }
    discount = coupon.discountType === "percent"
      ? subtotal * coupon.amount / 100
      : coupon.amount;
    discount = Math.min(subtotal, Math.max(0, discount));
  }
  const total = Number((subtotal - discount).toFixed(2));
  if (total <= 0) throw new AppError("Order total must be greater than zero.", 400);
  const totalCents = Math.round(total * 100);
  let remainingCents = totalCents;
  const orderItems = items.map((item, index) => {
    const itemCents = index === items.length - 1
      ? remainingCents
      : Math.min(remainingCents, Math.round(totalCents * item.price / subtotal));
    remainingCents -= itemCents;
    return { ...item, price: itemCents / 100 };
  });

  const timestamp = new Date();
  const order: OrderDocument = {
    _id: new ObjectId(),
    buyerId: userId,
    buyerEmail: user.email,
    items: orderItems,
    subtotal,
    discount,
    total,
    ...(input.couponCode ? { couponCode: input.couponCode.toUpperCase() } : {}),
    paymentStatus: "pending",
    paymentGateway: "stripe",
    pixelPointsAwarded: false,
    createdAt: timestamp,
    updatedAt: timestamp,
  };
  await database.collection<OrderDocument>("orders").insertOne(order);

  let checkoutSession: Stripe.Checkout.Session;
  try {
    checkoutSession = await stripe.checkout.sessions.create({
      mode: "payment",
      line_items: [{
        quantity: 1,
        price_data: {
          currency: "usd",
          unit_amount: Math.round(total * 100),
          product_data: {
            name: `PixelMart order ${order._id.toString().slice(-8)}`,
            description: `${items.length} digital ${items.length === 1 ? "product" : "products"}`,
          },
        },
      }],
      metadata: { orderId: order._id.toString(), buyerId: userId },
      customer_email: user.email,
      success_url: `${env.CLIENT_URL}/payment/success?orderId=${order._id.toString()}`,
      cancel_url: `${env.CLIENT_URL}/payment/cancelled`,
      expires_at: Math.floor(Date.now() / 1000) + 30 * 60,
    });
  } catch (error) {
    await database.collection<OrderDocument>("orders").updateOne(
      { _id: order._id, paymentStatus: "pending" },
      { $set: { paymentStatus: "failed", updatedAt: new Date() } },
    );
    throw error;
  }

  if (!checkoutSession.url) throw new AppError("Stripe did not return a checkout URL.");
  await database.collection<OrderDocument>("orders").updateOne(
    { _id: order._id },
    { $set: { transactionId: checkoutSession.id, updatedAt: new Date() } },
  );
  sendResponse(response, 201, {
    orderId: order._id.toString(),
    checkoutUrl: checkoutSession.url,
    total,
  }, "Order created. Complete payment to unlock downloads.");
}));

router.post("/:id/verify-payment", verifyToken, verifyBuyer, asyncHandler(async (request, response) => {
  const orderId = request.params.id;
  if (typeof orderId !== "string" || !ObjectId.isValid(orderId)) {
    throw new AppError("Order not found.", 404);
  }
  const database = await getDatabase();
  const orders = database.collection<OrderDocument>("orders");
  const filter = { _id: new ObjectId(orderId), buyerId: getAuthenticatedUserId(request) };
  let order = await orders.findOne(filter);
  if (!order) throw new AppError("Order not found.", 404);

  if (order.paymentStatus === "pending") {
    if (!order.transactionId) throw new AppError("Stripe checkout session was not saved for this order.", 409);
    const checkout = await stripe.checkout.sessions.retrieve(order.transactionId);
    order = await fulfillPaidStripeSession(checkout) ?? order;
  }

  sendResponse(response, 200, {
    order: toPublicOrder(order),
    confirmed: order.paymentStatus === "paid",
  });
}));

router.get(
  "/:id",
  verifyToken,
  verifyBuyer,
  verifyOrderOwner,
  asyncHandler(async (request, response) => {
    const orderId = request.params.id;
    if (typeof orderId !== "string" || !ObjectId.isValid(orderId)) throw new AppError("Order not found.", 404);
    const order = await (await getDatabase()).collection<OrderDocument>("orders").findOne({
      _id: new ObjectId(orderId),
      buyerId: getAuthenticatedUserId(request),
    });
    if (!order) throw new AppError("Order not found.", 404);
    sendResponse(response, 200, { order: toPublicOrder(order) });
  }),
);

export default router;
