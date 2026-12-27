import { Router } from "express";
import multer from "multer";
import { z } from "zod";
import { getDatabase } from "../config/db";
import { verifySeller } from "../middleware/verifyRole";
import { verifyToken } from "../middleware/verifyToken";
import type { UserDocument } from "../types";
import { asyncHandler } from "../utils/asyncHandler";
import { AppError } from "../utils/AppError";
import { uploadImageToImgbb } from "../utils/imgbb";
import { getAuthenticatedUser, getAuthenticatedUserId } from "../utils/requestUser";
import { sendResponse } from "../utils/sendResponse";
import { parseInput } from "../utils/validation";

const router = Router();
const upload = multer({
  storage: multer.memoryStorage(),
  limits: { fileSize: 5 * 1024 * 1024, files: 1 },
  fileFilter(_request, file, callback) {
    if (!file.mimetype.startsWith("image/")) {
      callback(new AppError("Profile image must be an image.", 400));
      return;
    }
    callback(null, true);
  },
});

function userFilter(user: UserDocument) {
  return { $or: [{ id: user.id ?? user._id.toString() }, { _id: user._id }] };
}

router.get("/profile", verifyToken, asyncHandler(async (request, response) => {
  const user = getAuthenticatedUser(request);
  sendResponse(response, 200, {
    profile: {
      id: getAuthenticatedUserId(request),
      name: user.name,
      email: user.email,
      image: user.image ?? null,
      phone: user.phone ?? "",
      bio: user.bio ?? "",
    },
  });
}));

router.put("/profile", verifyToken, upload.single("image"), asyncHandler(async (request, response) => {
  const input = parseInput(z.object({
    name: z.string().trim().min(1).max(120),
    phone: z.string().trim().max(30).optional(),
    bio: z.string().trim().max(1000).optional(),
    removeImage: z.enum(["true", "false"]).optional(),
  }), request.body);
  const user = getAuthenticatedUser(request);
  const changes: Record<string, unknown> = { name: input.name };
  if (input.phone !== undefined) changes.phone = input.phone;
  if (input.bio !== undefined) changes.bio = input.bio;
  if (input.removeImage === "true") {
    changes.image = null;
  } else if (request.file) {
    changes.image = await uploadImageToImgbb(request.file.buffer, request.file.originalname);
  }
  await (await getDatabase()).collection<UserDocument>("users").updateOne(userFilter(user), { $set: changes });
  sendResponse(response, 200, {
    profile: {
      id: getAuthenticatedUserId(request),
      name: input.name,
      image: input.removeImage === "true" ? null : request.file ? changes.image : user.image ?? null,
      phone: input.phone ?? user.phone ?? "",
      bio: input.bio ?? user.bio ?? "",
    },
  }, "Profile updated.");
}));

router.get("/seller/profile", verifyToken, verifySeller, asyncHandler(async (request, response) => {
  const user = getAuthenticatedUser(request);
  sendResponse(response, 200, {
    profile: {
      storeName: user.storeName ?? "",
      portfolio: user.portfolio ?? "",
      description: user.description ?? user.bio ?? "",
    },
  });
}));

router.put("/seller/profile", verifyToken, verifySeller, asyncHandler(async (request, response) => {
  const input = parseInput(z.object({
    storeName: z.string().trim().min(2).max(120),
    portfolio: z.union([z.string().url(), z.literal("")]).optional(),
    description: z.string().trim().max(2000).optional(),
  }), request.body);
  const user = getAuthenticatedUser(request);
  const changes = {
    storeName: input.storeName,
    portfolio: input.portfolio ?? "",
    description: input.description ?? "",
  };
  await (await getDatabase()).collection<UserDocument>("users").updateOne(userFilter(user), { $set: changes });
  sendResponse(response, 200, { profile: changes }, "Seller profile updated.");
}));

export default router;
