import { ObjectId } from "mongodb";
import type Stripe from "stripe";
import { connectToDatabase, getDatabase } from "../config/db";
import type { OrderDocument, UserDocument } from "../types";
import { AppError } from "./AppError";

export async function fulfillPaidStripeSession(checkout: Stripe.Checkout.Session) {
  if (checkout.payment_status !== "paid") return null;

  const orderId = checkout.metadata?.orderId;
  const buyerId = checkout.metadata?.buyerId;
  if (!orderId || !buyerId || !ObjectId.isValid(orderId)) {
    throw new AppError("Stripe session does not identify a valid order.", 400);
  }

  const database = await getDatabase();
  const orderCollection = database.collection<OrderDocument>("orders");
  const order = await orderCollection.findOne({
    _id: new ObjectId(orderId),
    buyerId,
    transactionId: checkout.id,
  });
  if (!order) throw new AppError("Matching order was not found for this Stripe session.", 404);
  if (Math.round(order.total * 100) !== checkout.amount_total || checkout.currency !== "usd") {
    throw new AppError("Stripe payment amount does not match the order.", 400);
  }

  const client = await connectToDatabase();
  const session = client.startSession();
  try {
    await session.withTransaction(async () => {
      const update = await orderCollection.updateOne(
        { _id: order._id, transactionId: checkout.id, paymentStatus: "pending", pixelPointsAwarded: { $ne: true } },
        { $set: {
          paymentStatus: "paid",
          paymentValidatedAt: new Date(),
          pixelPointsAwarded: true,
          updatedAt: new Date(),
        } },
        { session },
      );
      if (update.modifiedCount === 0) return;

      const userUpdate: Record<string, unknown> = {
        $inc: { pixelPoints: Math.floor(order.total) },
        $pull: { cart: { $in: order.items.map((item) => item.productId) } },
      };
      if (order.couponCode) {
        userUpdate.$addToSet = { "coupons.$[coupon].usedBy": buyerId };
        userUpdate.$inc = {
          ...(userUpdate.$inc as Record<string, number>),
          "coupons.$[coupon].usageCount": 1,
        };
      }

      const userResult = await database.collection<UserDocument>("users").updateOne(
        {
          $or: [
            { id: buyerId },
            { _id: buyerId },
            ...(ObjectId.isValid(buyerId) ? [{ _id: new ObjectId(buyerId) }] : []),
          ],
        },
        userUpdate,
        { session },
      );
      if (userResult.matchedCount !== 1) throw new AppError("Buyer account was not found.", 404);

      if (order.couponCode) {
        await database.collection<UserDocument>("users").updateOne(
          { role: "admin", "coupons.code": order.couponCode },
          {
            $addToSet: { "coupons.$[coupon].usedBy": buyerId },
            $inc: { "coupons.$[coupon].usageCount": 1 },
          },
          { session, arrayFilters: [{ "coupon.code": order.couponCode }] },
        );
      }

      for (const item of order.items) {
        await database.collection("products").updateOne(
          { _id: new ObjectId(item.productId) },
          { $inc: { totalSales: 1 } },
          { session },
        );
      }
    });
  } finally {
    await session.endSession();
  }

  return orderCollection.findOne({ _id: order._id });
}
