import { Router } from "express";
import { getDatabase } from "../config/db";
import { verifyAdmin, verifyBuyer, verifySeller } from "../middleware/verifyRole";
import { verifyToken } from "../middleware/verifyToken";
import type { OrderDocument, ProductDocument, ReviewDocument, UserDocument } from "../types";
import { asyncHandler } from "../utils/asyncHandler";
import { getAuthenticatedUser, getAuthenticatedUserId } from "../utils/requestUser";
import { toPublicProduct } from "../utils/publicProduct";
import { sendResponse } from "../utils/sendResponse";
import { toPublicOrder } from "./orders";
import { populateReviews } from "./reviews";

const router = Router();
const PLATFORM_COMMISSION_RATE = 0.1;

function getRecentMonths(count: number) {
  const current = new Date();
  return Array.from({ length: count }, (_value, index) => {
    const date = new Date(Date.UTC(current.getUTCFullYear(), current.getUTCMonth() - count + index + 1, 1));
    return {
      key: `${date.getUTCFullYear()}-${String(date.getUTCMonth() + 1).padStart(2, "0")}`,
      month: date.toLocaleString("en-US", { month: "short", timeZone: "UTC" }),
    };
  });
}

router.get("/buyer", verifyToken, verifyBuyer, asyncHandler(async (request, response) => {
  const buyerId = getAuthenticatedUserId(request);
  const database = await getDatabase();
  const orders = await database.collection<OrderDocument>("orders")
    .find({ buyerId }).sort({ createdAt: -1 }).toArray();
  const paidOrders = orders.filter((order) => order.paymentStatus === "paid");
  const reviewedProducts = await database.collection<ReviewDocument>("reviews")
    .countDocuments({ buyerId, status: "published" });
  const downloadableProducts = new Set(paidOrders.flatMap((order) => order.items.map((item) => item.productId))).size;
  const totalSpent = paidOrders.reduce((sum, order) => sum + order.total, 0);
  const user = getAuthenticatedUser(request);
  const stats = [
    { label: "Total orders", value: orders.length },
    { label: "Completed purchases", value: paidOrders.length },
    { label: "Pixel points", value: user.pixelPoints ?? 0 },
    { label: "Total spent", value: Number(totalSpent.toFixed(2)), format: "currency" },
    { label: "Published reviews", value: reviewedProducts },
    { label: "Products owned", value: downloadableProducts },
  ];
  sendResponse(response, 200, { stats, recentOrders: orders.slice(0, 5).map((order) => toPublicOrder(order)) });
}));

router.get("/seller", verifyToken, verifySeller, asyncHandler(async (request, response) => {
  const database = await getDatabase();
  const sellerId = getAuthenticatedUserId(request);
  const [products, orders] = await Promise.all([
    database.collection<ProductDocument>("products").find({ sellerId }).sort({ createdAt: -1 }).toArray(),
    database.collection<OrderDocument>("orders")
      .find({ paymentStatus: "paid", "items.sellerId": sellerId }).sort({ createdAt: -1 }).toArray(),
  ]);
  const sellerOrders = orders.map((order) => ({
    ...order,
    items: order.items.filter((item) => item.sellerId === sellerId),
  }));
  const gross = sellerOrders.reduce(
    (sum, order) => sum + order.items.reduce((orderSum, item) => orderSum + item.price, 0),
    0,
  );
  const commission = Number((gross * PLATFORM_COMMISSION_RATE).toFixed(2));
  const net = Number((gross - commission).toFixed(2));
  const productStatuses = products.reduce<Record<ProductDocument["status"], number>>((counts, product) => {
    counts[product.status] = (counts[product.status] ?? 0) + 1;
    return counts;
  }, { pending: 0, approved: 0, rejected: 0, archived: 0 });
  const reviewCount = products.reduce((sum, product) => sum + product.reviewCount, 0);
  const weightedRating = reviewCount
    ? products.reduce((sum, product) => sum + product.averageRating * product.reviewCount, 0) / reviewCount
    : 0;
  const salesByMonth = new Map(getRecentMonths(6).map(({ key }) => [key, 0]));
  for (const order of sellerOrders) {
    const date = order.createdAt;
    const key = `${date.getUTCFullYear()}-${String(date.getUTCMonth() + 1).padStart(2, "0")}`;
    if (salesByMonth.has(key)) {
      salesByMonth.set(key, (salesByMonth.get(key) ?? 0)
        + order.items.reduce((sum, item) => sum + item.price, 0));
    }
  }
  const ownedProductIds = products.map((product) => product._id.toString());
  const reviews = ownedProductIds.length
    ? await database.collection<ReviewDocument>("reviews")
      .find({ productId: { $in: ownedProductIds }, status: "published" })
      .sort({ createdAt: -1 }).limit(50).toArray()
    : [];
  const stats = [
    { label: "Gross sales", value: Number(gross.toFixed(2)), format: "currency" },
    { label: "Commission", value: commission, format: "currency" },
    { label: "Net earnings", value: net, format: "currency" },
    { label: "Products", value: products.length },
    { label: "Items sold", value: sellerOrders.reduce((sum, order) => sum + order.items.length, 0) },
    { label: "Approved products", value: productStatuses.approved ?? 0 },
    { label: "Pending products", value: productStatuses.pending ?? 0 },
    { label: "Rejected products", value: productStatuses.rejected ?? 0 },
    { label: "Average rating", value: Number(weightedRating.toFixed(1)) },
  ];
  const sales = getRecentMonths(6).map(({ key, month }) => ({
    month,
    sales: Number((salesByMonth.get(key) ?? 0).toFixed(2)),
  }));
  sendResponse(response, 200, {
    stats,
    sales,
    gross: Number(gross.toFixed(2)),
    commission,
    net,
    orders: sellerOrders.map((order) => toPublicOrder(order, { includeBuyerEmail: false })),
    products: products.map((product) => toPublicProduct(product, getAuthenticatedUser(request))),
    topProducts: [...products]
      .sort((left, right) => right.totalSales - left.totalSales)
      .slice(0, 5)
      .map((product) => ({ _id: product._id.toString(), name: product.name, totalSales: product.totalSales })),
    reviews: await populateReviews(reviews),
  });
}));

router.get("/admin", verifyToken, verifyAdmin, asyncHandler(async (_request, response) => {
  const database = await getDatabase();
  const usersCollection = database.collection<UserDocument>("users");
  const [buyers, sellers, admins, products, pendingProducts, sellerApplications, paidOrders, allOrders, registeredUsers] = await Promise.all([
    usersCollection.countDocuments({ role: "buyer" }),
    usersCollection.countDocuments({ role: "seller" }),
    usersCollection.countDocuments({ role: "admin" }),
    database.collection<ProductDocument>("products").countDocuments(),
    database.collection<ProductDocument>("products").countDocuments({ status: "pending" }),
    database.collection("sellerApplications").countDocuments({ status: "pending" }),
    database.collection<OrderDocument>("orders").find({ paymentStatus: "paid" }).toArray(),
    database.collection<OrderDocument>("orders").countDocuments(),
    usersCollection.find({}, { projection: { createdAt: 1 } }).toArray(),
  ]);
  const users = buyers + sellers + admins;
  const gross = paidOrders.reduce((sum, order) => sum + order.total, 0);
  const months = getRecentMonths(6);
  const monthlySales = new Map(months.map(({ key }) => [key, 0]));
  for (const order of paidOrders) {
    const key = `${order.createdAt.getUTCFullYear()}-${String(order.createdAt.getUTCMonth() + 1).padStart(2, "0")}`;
    if (monthlySales.has(key)) monthlySales.set(key, (monthlySales.get(key) ?? 0) + order.total);
  }
  const productDocs = await database.collection<ProductDocument>("products").find()
    .project({ _id: 1, category: 1 }).toArray();
  const categoryByProduct = new Map(productDocs.map((product) => [product._id.toString(), product.category]));
  const categoryTotals = new Map<string, number>();
  for (const order of paidOrders) {
    for (const item of order.items) {
      const category = categoryByProduct.get(item.productId) ?? "Other";
      categoryTotals.set(category, (categoryTotals.get(category) ?? 0) + item.price);
    }
  }
  const registrationsByMonth = new Map(months.map(({ key }) => [key, 0]));
  for (const user of registeredUsers) {
    const date = user.createdAt;
    if (!(date instanceof Date)) continue;
    const key = `${date.getUTCFullYear()}-${String(date.getUTCMonth() + 1).padStart(2, "0")}`;
    if (registrationsByMonth.has(key)) {
      registrationsByMonth.set(key, (registrationsByMonth.get(key) ?? 0) + 1);
    }
  }
  const stats = [
    { label: "Total users", value: users },
    { label: "Products", value: products },
    { label: "Pending seller applications", value: sellerApplications },
    { label: "Paid sales", value: Number(gross.toFixed(2)), format: "currency" },
    { label: "Buyers", value: buyers },
    { label: "Sellers", value: sellers },
    { label: "Administrators", value: admins },
    { label: "Pending products", value: pendingProducts },
    { label: "Orders", value: allOrders },
  ];
  sendResponse(response, 200, {
    stats,
    monthlySales: months.map(({ key, month }) => ({
      month,
      sales: Number((monthlySales.get(key) ?? 0).toFixed(2)),
    })),
    categorySales: [...categoryTotals].map(([name, value]) => ({
      name,
      value: Number(value.toFixed(2)),
    })),
    userRegistrations: months.map(({ key, month }) => ({
      month,
      users: registrationsByMonth.get(key) ?? 0,
    })),
  });
}));

export default router;
