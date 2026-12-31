import { MongoClient } from "mongodb";
import { env } from "./env";

const client = new MongoClient(env.MONGODB_URI);
let connection: Promise<MongoClient> | undefined;
let indexesReady: Promise<void> | undefined;

export async function connectToDatabase() {
  connection ??= client.connect();
  return connection;
}

export async function checkDatabaseConnection() {
  await connectToDatabase();
  await client.db("pixelmart").command({ ping: 1 });
}

export async function getDatabase() {
  const connectedClient = await connectToDatabase();
  const database = connectedClient.db("pixelmart");
  indexesReady ??= createIndexes(database);
  await indexesReady;
  return database;
}

async function createIndexes(database: ReturnType<MongoClient["db"]>) {
  await Promise.all([
    database.collection("products").createIndex({ status: 1, createdAt: -1 }),
    database.collection("products").createIndex({ status: 1, totalSales: -1, createdAt: -1 }),
    database.collection("products").createIndex({ status: 1, category: 1, totalSales: -1 }),
    database.collection("products").createIndex({ category: 1, price: 1 }),
    database.collection("products").createIndex({ totalSales: -1 }),
    database
      .collection("products")
      .createIndex({ name: "text", fullDescription: "text", tags: "text" }),
    database.collection("products").createIndex({ sellerId: 1 }),
    database.collection("orders").createIndex({ buyerId: 1, createdAt: -1 }),
    database
      .collection("orders")
      .createIndex({ "items.sellerId": 1, paymentStatus: 1 }),
    database
      .collection("orders")
      .createIndex({ paymentStatus: 1, createdAt: -1 }),
    database
      .collection("orders")
      .createIndex({ transactionId: 1 }, { sparse: true, unique: true }),
    database
      .collection("reviews")
      .createIndex({ productId: 1, buyerId: 1 }, { unique: true }),
    database.collection("users").createIndex({ email: 1 }, { unique: true }),
    database.collection("categories").createIndex({ isActive: 1, name: 1 }),
    database
      .collection("categories")
      .createIndex({ slug: 1 }, { unique: true }),
    database
      .collection("editorialReviews")
      .createIndex({ productId: 1 }, { unique: true }),
    database
      .collection("editorialReviews")
      .createIndex({ published: 1, createdAt: -1 }),
    database
      .collection("sellerApplications")
      .createIndex({ userId: 1 }, { unique: true }),
  ]);
}
