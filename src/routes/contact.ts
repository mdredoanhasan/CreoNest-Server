import { Router } from "express";
import { ObjectId } from "mongodb";
import { z } from "zod";
import { getDatabase } from "../config/db";
import { asyncHandler } from "../utils/asyncHandler";
import { sendResponse } from "../utils/sendResponse";
import { parseInput } from "../utils/validation";

const router = Router();

router.post("/", asyncHandler(async (request, response) => {
  const input = parseInput(z.object({
    name: z.string().trim().min(1).max(120),
    email: z.string().trim().email().max(254),
    message: z.string().trim().min(1).max(5000),
  }), request.body);
  const result = await (await getDatabase()).collection("contactMessages").insertOne({
    _id: new ObjectId(),
    ...input,
    status: "new",
    createdAt: new Date(),
  });
  sendResponse(response, 201, { id: result.insertedId.toString() }, "Message received.");
}));

export default router;
