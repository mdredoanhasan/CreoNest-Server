import { Router } from "express";
import { ObjectId } from "mongodb";
import { z } from "zod";
import { connectToDatabase, getDatabase } from "../config/db";
import { verifyBuyer, verifyAdmin } from "../middleware/verifyRole";
import { verifyToken } from "../middleware/verifyToken";
import type { SellerApplicationDocument, UserDocument } from "../types";
import { asyncHandler } from "../utils/asyncHandler";
import { AppError } from "../utils/AppError";
import { getAuthenticatedUserId } from "../utils/requestUser";
import { sendResponse } from "../utils/sendResponse";
import { parseInput } from "../utils/validation";

const router = Router();
const applicationSchema = z.object({
  storeName: z.string().trim().min(2).max(100),
  phone: z.string().trim().min(5).max(40),
  category: z.string().trim().min(2).max(80),
  portfolio: z.union([z.string().url(), z.literal("")]).optional(),
  description: z.string().trim().min(10).max(2000),
});

router.get("/seller/apply", verifyToken, verifyBuyer, asyncHandler(async (request, response) => {
  const application = await (await getDatabase()).collection<SellerApplicationDocument>("sellerApplications")
    .findOne({ userId: getAuthenticatedUserId(request) });
  sendResponse(response, 200, { application });
}));

router.post("/seller/apply", verifyToken, verifyBuyer, asyncHandler(async (request, response) => {
  const input = parseInput(applicationSchema, request.body);
  const database = await getDatabase();
  const userId = getAuthenticatedUserId(request);
  const applications = database.collection<SellerApplicationDocument>("sellerApplications");
  const existing = await applications.findOne({ userId });
  if (existing && existing.status !== "rejected") {
    throw new AppError("An active seller application already exists.", 409);
  }

  const timestamp = new Date();
  const application = {
    ...input,
    userId,
    status: "pending" as const,
    createdAt: existing?.createdAt ?? timestamp,
    updatedAt: timestamp,
  };
  if (existing) {
    await applications.updateOne({ _id: existing._id }, { $set: application });
    sendResponse(response, 200, { application: { ...existing, ...application } }, "Seller application submitted.");
    return;
  }
  const _id = new ObjectId();
  await applications.insertOne({ ...application, _id });
  sendResponse(response, 201, { application: { ...application, _id } }, "Seller application submitted.");
}));

router.get("/admin/sellers", verifyToken, verifyAdmin, asyncHandler(async (_request, response) => {
  const database = await getDatabase();
  const applications = await database.collection<SellerApplicationDocument>("sellerApplications")
    .find().sort({ createdAt: -1 }).toArray();
  const userIds = [...new Set(applications.map((application) => application.userId))];
  const users = userIds.length
    ? await database.collection<UserDocument>("users").find({
      $or: [{ id: { $in: userIds } }, { _id: { $in: userIds } }],
    }).toArray()
    : [];
  const userById = new Map(users.map((user) => [user.id ?? user._id.toString(), user]));
  const items = applications.map((application) => {
    const user = userById.get(application.userId);
    return {
      ...application,
      _id: application._id.toString(),
      applicantName: user?.name ?? "Unknown applicant",
      email: user?.email ?? "",
    };
  });
  sendResponse(response, 200, { items });
}));

router.patch("/admin/sellers", verifyToken, verifyAdmin, asyncHandler(async (request, response) => {
  const input = parseInput(z.object({
    id: z.string().refine(ObjectId.isValid, "Application ID is invalid."),
    status: z.enum(["approved", "rejected"]),
  }), request.body);
  const database = await getDatabase();
  const applicationId = new ObjectId(input.id);
  const application = await database.collection<SellerApplicationDocument>("sellerApplications")
    .findOne({ _id: applicationId });
  if (!application) throw new AppError("Seller application not found.", 404);
  if (application.status !== "pending") throw new AppError("Only pending applications can be reviewed.", 409);

  const client = await connectToDatabase();
  const session = client.startSession();
  try {
    await session.withTransaction(async () => {
      const update = await database.collection<SellerApplicationDocument>("sellerApplications").updateOne(
        { _id: applicationId, status: "pending" },
        { $set: { status: input.status, updatedAt: new Date() } },
        { session },
      );
      if (update.modifiedCount !== 1) throw new AppError("Seller application was already reviewed.", 409);

      if (input.status === "approved") {
        const userUpdate = await database.collection<UserDocument>("users").updateOne(
          { $or: [{ id: application.userId }, { _id: application.userId }] },
          {
            $set: {
              role: "seller",
              storeName: application.storeName,
              portfolio: application.portfolio ?? "",
              description: application.description,
            },
          },
          { session },
        );
        if (userUpdate.matchedCount !== 1) throw new AppError("Applicant account was not found.", 404);
      }
    });
  } finally {
    await session.endSession();
  }
  const updatedApplication = await database.collection<SellerApplicationDocument>("sellerApplications")
    .findOne({ _id: applicationId });
  sendResponse(response, 200, { application: updatedApplication }, `Seller application ${input.status}.`);
}));

export default router;
