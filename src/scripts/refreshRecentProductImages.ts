import { connectToDatabase } from "../config/db";
import type { ProductDocument } from "../types";
import { findStoredFile, storeFile } from "../utils/mongoFileStorage";

const imageOverrides = [
  {
    name: "Fieldnotes Design Tokens Pack",
    category: "UI Kits",
    photoId: "photo-1558655146-9f40138edfeb",
  },
  {
    name: "Studio Weekly Focus Planner",
    category: "Templates",
    photoId: "photo-1456324504439-367cee3b3c32",
  },
  {
    name: "Shape Garden Illustration Pack",
    category: "Illustrations",
    photoId: "photo-1513364776144-60967b0f800f",
  },
  {
    name: "Launchpad React UI Starter",
    category: "Source Code",
    photoId: "photo-1515879218367-8466d910aaa4",
  },
  {
    name: "Creator Pricing Planner",
    category: "E-books",
    photoId: "photo-1497633762265-9d179a990aa6",
  },
  {
    name: "Founders Pitch Storyboard",
    category: "Presentations",
    photoId: "photo-1454165804606-c3d57bc86b40",
  },
  {
    name: "Orbit Minimal Icon Set",
    category: "Graphics",
    photoId: "photo-1557683316-973673baf926",
  },
  {
    name: "Colorfield Social Graphics Palette",
    category: "Graphics",
    photoId: "photo-1541701494587-cb58502866ab",
  },
  {
    name: "Paperline Portfolio Landing Template",
    category: "Templates",
    photoId: "photo-1467232004584-a241de8bcf5d",
  },
  {
    name: "Aurora Workspace Dashboard UI Kit",
    category: "UI Kits",
    photoId: "photo-1460925895917-afdab827c52f",
  },
];

function getImageUrl(photoId: string) {
  return `https://images.unsplash.com/${photoId}?auto=format&fit=crop&w=1200&q=85`;
}

async function cacheImageOnServer(sourceUrl: string, productName: string) {
  const response = await fetch(sourceUrl, { signal: AbortSignal.timeout(20_000) });
  if (!response.ok) {
    throw new Error(`Could not fetch the replacement image for ${productName}: ${response.status}.`);
  }

  const contentType = response.headers.get("content-type")?.split(";")[0].trim() ?? "";
  if (!contentType.startsWith("image/")) {
    throw new Error(`The replacement image for ${productName} is not an image.`);
  }

  const image = Buffer.from(await response.arrayBuffer());
  if (!image.length || image.length > 5 * 1024 * 1024) {
    throw new Error(`The replacement image for ${productName} must be 5 MB or smaller.`);
  }

  const extension = contentType.slice("image/".length).replace(/[^a-z0-9]/gi, "") || "img";
  const filename = `${productName.toLowerCase().replace(/[^a-z0-9]+/g, "-")}.${extension}`;
  const fileId = await storeFile(image, filename, contentType, "public");
  return `/api/files/${fileId}`;
}

async function refreshRecentProductImages() {
  const client = await connectToDatabase();
  try {
    const collection = client.db("pixelmart").collection<ProductDocument>("products");
    const products = await collection.find({
      status: "approved",
      $or: imageOverrides.map(({ name, category }) => ({ name, category })),
    }).toArray();

    if (products.length !== imageOverrides.length) {
      throw new Error(
        `Expected ${imageOverrides.length} matching products, found ${products.length}.`,
      );
    }

    const productsByName = new Map(products.map((product) => [product.name, product]));
    const pendingUpdates = [];
    for (const override of imageOverrides) {
      const product = productsByName.get(override.name);
      if (!product || product.category !== override.category) {
        throw new Error(`Could not uniquely match ${override.name}.`);
      }

      const fileId = /^\/api\/files\/([a-f\d]{24})$/i.exec(product.thumbnail)?.[1];
      const storedFile = fileId ? await findStoredFile(fileId, "public") : null;
      const contentType = storedFile?.metadata?.contentType;
      const image = storedFile && typeof contentType === "string" && contentType.startsWith("image/")
        ? product.thumbnail
        : await cacheImageOnServer(getImageUrl(override.photoId), override.name);
      const previewMatches = product.previewImages.length === 1
        && product.previewImages[0] === image;

      if (product.thumbnail !== image || !previewMatches) {
        pendingUpdates.push({ product, image });
      }
    }

    if (pendingUpdates.length) {
      const result = await collection.bulkWrite(pendingUpdates.map(({ product, image }) => ({
        updateOne: {
          filter: { _id: product._id },
          update: {
            $set: {
              thumbnail: image,
              previewImages: [image],
              updatedAt: new Date(),
            },
          },
        },
      })));

      if (result.matchedCount !== pendingUpdates.length
        || result.modifiedCount !== pendingUpdates.length) {
        throw new Error(`Updated ${result.modifiedCount} of ${pendingUpdates.length} products.`);
      }
    }

    const verifiedProducts = await collection.find({
      _id: { $in: products.map(({ _id }) => _id) },
    }).toArray();
    const uniqueImages = new Set(verifiedProducts.map(({ thumbnail }) => thumbnail));
    const allPreviewsMatch = verifiedProducts.every(({ thumbnail, previewImages }) =>
      previewImages.length === 1 && previewImages[0] === thumbnail,
    );
    const storedImages = await Promise.all(verifiedProducts.map(async ({ thumbnail }) => {
      const fileId = /^\/api\/files\/([a-f\d]{24})$/i.exec(thumbnail)?.[1];
      if (!fileId) return false;
      const file = await findStoredFile(fileId, "public");
      return typeof file?.metadata?.contentType === "string"
        && file.metadata.contentType.startsWith("image/");
    }));

    if (verifiedProducts.length !== imageOverrides.length
      || uniqueImages.size !== imageOverrides.length
      || !allPreviewsMatch
      || !storedImages.every(Boolean)) {
      throw new Error("Recent product image verification failed.");
    }

    console.log(`Verified ${verifiedProducts.length} unique images in public server storage.`);
  } finally {
    await client.close();
  }
}

refreshRecentProductImages().catch((error: unknown) => {
  console.error("Could not refresh recent product images.", error);
  process.exitCode = 1;
});
