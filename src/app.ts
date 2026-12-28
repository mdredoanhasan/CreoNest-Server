/// <reference path="./types/express.d.ts" />
import express from "express";
import cors from "cors";
import { checkDatabaseConnection } from "./config/db";
import { env } from "./config/env";
import { AppError } from "./utils/AppError";
import { errorHandler } from "./middleware/errorHandler";
import { notFound } from "./middleware/notFound";
import { betterAuthHandler } from "./routes/auth";
import categoriesRouter from "./routes/categories";
import productsRouter from "./routes/products";
import filesRouter from "./routes/files";
import sellerApplicationsRouter from "./routes/sellerApplications";
import cartRouter from "./routes/cart";
import ordersRouter from "./routes/orders";
import paymentsRouter from "./routes/payments";
import reviewsRouter, { adminReviewsRouter } from "./routes/reviews";
import couponsRouter from "./routes/coupons";
import adminRouter from "./routes/admin";
import dashboardRouter from "./routes/dashboard";
import profileRouter from "./routes/profile";
import wishlistRouter from "./routes/wishlist";
import statsRouter from "./routes/stats";
import assetOfDayRouter from "./routes/assetOfDay";
import aiRouter from "./routes/ai";
import contactRouter from "./routes/contact";

const app = express();
const allowedOrigins = new Set([env.CLIENT_URL]);
if (env.NODE_ENV === "development") {
  allowedOrigins.add("http://localhost:3000");
}

app.get("/", (_request, response) => {
  response.json({
    success: true,
    message: "PixelMart API is running.",
    endpoints: { health: "/health", readiness: "/ready" },
  });
});

app.use(
  cors({
    origin(origin, callback) {
      if (!origin || allowedOrigins.has(origin)) {
        callback(null, true);
        return;
      }
      callback(new AppError("Origin is not allowed by CORS.", 403));
    },
    credentials: true,
    allowedHeaders: ["Content-Type", "Authorization", "Stripe-Signature"],
    methods: ["GET", "POST", "PUT", "PATCH", "DELETE", "OPTIONS"],
  }),
);

app.get("/health", (_request, response) => {
  response.json({ success: true, data: { status: "ok" } });
});

app.get("/ready", async (_request, response) => {
  try {
    await checkDatabaseConnection();
    response.json({
      success: true,
      data: { status: "ready", database: "connected" },
    });
  } catch (error) {
    console.error("MongoDB readiness check failed.", error);
    response.status(503).json({
      success: false,
      data: { status: "not_ready", database: "disconnected" },
      error: "Database connection failed.",
    });
  }
});

app.all("/api/auth/{*path}", betterAuthHandler);
app.use("/api/payments/webhook", express.raw({ type: "application/json" }));
app.use(express.json({ limit: "1mb" }));

app.use("/api/categories", categoriesRouter);
app.use("/api/files", filesRouter);
app.use("/api/products", productsRouter);
app.use("/api", sellerApplicationsRouter);
app.use("/api/cart", cartRouter);
app.use("/api/orders", ordersRouter);
app.use("/api/payments", paymentsRouter);
app.use("/api/reviews", reviewsRouter);
app.use("/api/admin/reviews", adminReviewsRouter);
app.use("/api/admin/coupons", couponsRouter);
app.use("/api/admin", adminRouter);
app.use("/api/dashboard", dashboardRouter);
app.use("/api", profileRouter);
app.use("/api/wishlist", wishlistRouter);
app.use("/api/stats", statsRouter);
app.use("/api/asset-of-day", assetOfDayRouter);
app.use("/api/ai", aiRouter);
app.use("/api/contact", contactRouter);

app.use(notFound);
app.use(errorHandler);

export default app;
