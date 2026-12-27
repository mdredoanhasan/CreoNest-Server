import { GridFSBucket, ObjectId } from "mongodb";
import { getDatabase } from "../config/db";

export type FileVisibility = "public" | "private";

async function getBucket() {
  return new GridFSBucket(await getDatabase(), { bucketName: "assets" });
}

export async function storeFile(
  buffer: Buffer,
  filename: string,
  contentType: string,
  visibility: FileVisibility,
) {
  const bucket = await getBucket();
  const upload = bucket.openUploadStream(filename, {
    metadata: { contentType, visibility },
  });

  return new Promise<string>((resolve, reject) => {
    upload.once("error", reject);
    upload.once("finish", () => resolve(upload.id.toString()));
    upload.end(buffer);
  });
}

export async function findStoredFile(id: string, visibility?: FileVisibility) {
  if (!ObjectId.isValid(id)) return null;
  const bucket = await getBucket();
  return bucket.find({
    _id: new ObjectId(id),
    ...(visibility ? { "metadata.visibility": visibility } : {}),
  }).limit(1).next();
}

export async function openStoredFile(id: string) {
  const bucket = await getBucket();
  return bucket.openDownloadStream(new ObjectId(id));
}
