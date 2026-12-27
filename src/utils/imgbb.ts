import { z } from "zod";
import { env } from "../config/env";
import { AppError } from "./AppError";

const uploadResponseSchema = z.object({
  success: z.boolean(),
  data: z.object({ url: z.string().url() }).optional(),
});

export async function uploadImageToImgbb(image: Buffer, filename: string) {
  if (image.length > 5 * 1024 * 1024) {
    throw new AppError("Images must be 5 MB or smaller.", 413);
  }

  const form = new URLSearchParams({
    image: image.toString("base64"),
    name: filename.replace(/\.[^.]+$/, "").replace(/[^a-zA-Z0-9._-]/g, "-"),
  });
  let response: Response;
  try {
    response = await fetch(
      `https://api.imgbb.com/1/upload?key=${encodeURIComponent(env.IMGBB_API_KEY)}`,
      { method: "POST", body: form },
    );
  } catch {
    throw new AppError("Image hosting service could not be reached.", 502);
  }
  const payload: unknown = await response.json();
  const result = uploadResponseSchema.safeParse(payload);
  if (!response.ok || !result.success || !result.data.success || !result.data.data?.url) {
    throw new AppError("Image hosting service could not save the image.", 502);
  }
  return result.data.data.url;
}
