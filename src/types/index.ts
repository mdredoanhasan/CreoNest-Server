import type { ObjectId } from "mongodb";

export type UserRole = "admin" | "seller" | "buyer";
export type AccountStatus = "active" | "blocked";

export type Coupon = {
  _id: string;
  code: string;
  discountType: "percent" | "fixed";
  amount: number;
  expiresAt: Date;
  usageLimit: number;
  usageCount: number;
  usedBy: string[];
};

export type UserDocument = {
  _id: string | ObjectId;
  id?: string;
  email: string;
  name: string;
  image?: string | null;
  role: UserRole;
  status?: AccountStatus;
  bio?: string;
  storeName?: string;
  portfolio?: string;
  description?: string;
  phone?: string;
  wishlist?: string[];
  pixelPoints?: number;
  coupons?: Coupon[];
  cart?: string[];
  createdAt?: Date;
};

export type CategoryDocument = {
  _id: ObjectId;
  name: string;
  slug: string;
  description?: string;
  image?: string;
  isActive: boolean;
  createdAt: Date;
};

export type ProductDocument = {
  _id: ObjectId;
  name: string;
  category: string;
  shortDescription: string;
  fullDescription: string;
  thumbnail: string;
  sellerName?: string;
  previewImages: string[];
  fileKey: string;
  fileName?: string;
  price: number;
  discountPrice?: number;
  tags: string[];
  fileType: string;
  fileSize: number;
  licenseType: "personal" | "commercial";
  livePreviewUrl?: string;
  status: "pending" | "approved" | "rejected" | "archived";
  rejectionReason?: string;
  sellerId: string;
  totalSales: number;
  averageRating: number;
  reviewCount: number;
  createdAt: Date;
  updatedAt: Date;
};

export type OrderItem = {
  productId: string;
  sellerId: string;
  name: string;
  thumbnail: string;
  price: number;
  fileKey: string;
  fileName?: string;
  fileType: string;
};

export type OrderDocument = {
  _id: ObjectId;
  buyerId: string;
  buyerEmail: string;
  items: OrderItem[];
  subtotal: number;
  discount: number;
  total: number;
  couponCode?: string;
  paymentStatus: "pending" | "paid" | "failed" | "expired";
  transactionId?: string;
  paymentGateway?: "stripe";
  paymentValidatedAt?: Date;
  pixelPointsAwarded?: boolean;
  createdAt: Date;
  updatedAt: Date;
};

export type ReviewDocument = {
  _id: ObjectId;
  productId: string;
  buyerId: string;
  reviewerName: string;
  rating: number;
  comment: string;
  status: "published" | "removed";
  moderationReason?: string;
  createdAt: Date;
  updatedAt: Date;
};

export type EditorialNoteDocument = {
  _id: ObjectId;
  productId: string;
  author: string;
  comment: string;
  published: boolean;
  createdAt: Date;
};

export type SellerApplicationDocument = {
  _id: ObjectId;
  userId: string;
  storeName: string;
  phone: string;
  category: string;
  portfolio?: string;
  description: string;
  status: "pending" | "approved" | "rejected";
  createdAt: Date;
  updatedAt: Date;
};

export type AuthenticatedUser = Omit<UserDocument, "_id"> & { id: string };
export type PixelPointLevel = {
  pixelPoints: number;
  level: "Newbie" | "Collector" | "Pro Collector" | "Legend";
  nextLevelAt: number | null;
};
