import type { ProductDocument, UserDocument } from "../types";

export function toPublicProduct(product: ProductDocument, seller?: UserDocument | null) {
  const { fileKey, fullDescription, fileSize, licenseType, _id, ...safeProduct } = product;
  return {
    ...safeProduct,
    _id: _id.toString(),
    description: fullDescription,
    ...(fileKey ? { fileSize: `${(fileSize / 1024 / 1024).toFixed(1)} MB` } : {}),
    licenseType: licenseType === "commercial" ? "Commercial Use" : "Personal Use",
    sellerName: seller?.name ?? product.sellerName ?? "PixelMart Creator",
    seller: seller ? {
      _id: seller.id ?? seller._id.toString(),
      name: seller.name,
      image: seller.image ?? undefined,
      storeName: seller.storeName ?? seller.name,
      portfolio: seller.portfolio ?? undefined,
      description: seller.description ?? seller.bio ?? undefined,
    } : undefined,
    isPurchasable: Boolean(fileKey),
  };
}
