import { Router } from "express";
import { AppError } from "../utils/AppError";
import { asyncHandler } from "../utils/asyncHandler";
import { findStoredFile, openStoredFile } from "../utils/mongoFileStorage";

const router = Router();

router.get("/:id", asyncHandler(async (request, response, next) => {
  const fileId = request.params.id;
  if (typeof fileId !== "string") throw new AppError("File not found.", 404);
  const file = await findStoredFile(fileId, "public");
  const contentType = file?.metadata?.contentType;
  if (!file || typeof contentType !== "string" || !contentType.startsWith("image/")) {
    throw new AppError("File not found.", 404);
  }

  response.setHeader("Content-Type", contentType);
  response.setHeader("Content-Length", file.length);
  response.setHeader("Cache-Control", "public, max-age=31536000, immutable");
  const stream = await openStoredFile(fileId);
  stream.on("error", (error) => {
    if (response.headersSent) response.destroy(error);
    else next(error);
  });
  stream.pipe(response);
}));

export default router;
