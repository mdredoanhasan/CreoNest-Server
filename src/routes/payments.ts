import { Router } from "express";
import { ObjectId } from "mongodb";
import Stripe from "stripe";
import { getDatabase } from "../config/db";
import { stripe } from "../config/stripe";
import { env } from "../config/env";
import type { OrderDocument } from "../types";
import { asyncHandler } from "../utils/asyncHandler";
import { AppError } from "../utils/AppError";
import { fulfillPaidStripeSession } from "../utils/fulfillStripePayment";
import { sendResponse } from "../utils/sendResponse";

const router = Router();

router.post("/webhook", asyncHandler(async (request, response) => {
  if (!env.STRIPE_WEBHOOK_SECRET) {
    throw new AppError("Stripe webhooks are not configured.", 503);
  }
  const signature = request.header("stripe-signature");
  if (!signature || !Buffer.isBuffer(request.body)) {
    throw new AppError("A valid Stripe webhook signature and raw request body are required.", 400);
  }

  let event: ReturnType<typeof stripe.webhooks.constructEvent>;
  try {
    event = stripe.webhooks.constructEvent(request.body, signature, env.STRIPE_WEBHOOK_SECRET);
  } catch (error) {
    if (error instanceof Stripe.errors.StripeSignatureVerificationError) {
      throw new AppError("Stripe webhook signature verification failed.", 400);
    }
    throw error;
  }

  if (event.type === "checkout.session.expired" || event.type === "checkout.session.async_payment_failed") {
    const checkout = event.data.object;
    const orderId = checkout.metadata?.orderId;
    if (orderId && ObjectId.isValid(orderId)) {
      await (await getDatabase()).collection<OrderDocument>("orders").updateOne(
        { _id: new ObjectId(orderId), transactionId: checkout.id, paymentStatus: "pending" },
        { $set: {
          paymentStatus: event.type === "checkout.session.expired" ? "expired" : "failed",
          updatedAt: new Date(),
        } },
      );
    }
    sendResponse(response, 200, { received: true });
    return;
  }
  if (event.type !== "checkout.session.completed" && event.type !== "checkout.session.async_payment_succeeded") {
    sendResponse(response, 200, { received: true });
    return;
  }
  const checkout = event.data.object;
  if (checkout.payment_status !== "paid") {
    sendResponse(response, 200, { received: true, paymentStatus: checkout.payment_status });
    return;
  }
  await fulfillPaidStripeSession(checkout);
  sendResponse(response, 200, { received: true });
}));

export default router;
