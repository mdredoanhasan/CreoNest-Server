import type { RequestHandler } from "express";
import { ObjectId } from "mongodb";
import { env } from "../config/env";
import { getDatabase } from "../config/db";
import { asyncHandler } from "../utils/asyncHandler";
import { AppError } from "../utils/AppError";
import type { UserDocument } from "../types";

async function createRemoteJwks() {
  const { createRemoteJWKSet } = await import("jose");
  return createRemoteJWKSet(new URL(env.BETTER_AUTH_JWKS_URL));
}

let remoteJwksPromise: ReturnType<typeof createRemoteJwks> | undefined;

export const verifyToken: RequestHandler = asyncHandler(async (request, _response, next) => {
  const authorization = request.header("authorization");
  if (!authorization) {
    throw new AppError("Authorization token is required.", 401);
  }

  const match = authorization.match(/^Bearer\s+(.+)$/i);
  if (!match) {
    throw new AppError("Authorization must use a Bearer token.", 401);
  }

  const jose = await import("jose");
  remoteJwksPromise ??= createRemoteJwks();

  let subject: string;
  try {
    const { payload } = await jose.jwtVerify(match[1], await remoteJwksPromise);
    if (typeof payload.sub !== "string" || !payload.sub) {
      throw new AppError("Token does not identify a user.", 401);
    }
    subject = payload.sub;
  } catch (error) {
    if (error instanceof AppError) throw error;
    if (error instanceof jose.errors.JWTExpired) {
      throw new AppError("Authorization token has expired.", 401);
    }
    if (error instanceof jose.errors.JOSEError) {
      throw new AppError("Authorization token is invalid.", 401);
    }
    throw error;
  }

  const database = await getDatabase();
  const user = await database.collection<UserDocument>("users").findOne({
    $or: [
      { _id: subject },
      { id: subject },
      ...(ObjectId.isValid(subject) ? [{ _id: new ObjectId(subject) }] : []),
    ],
  });
  if (!user) {
    throw new AppError("Account was not found.", 401);
  }
  if (!user.role) {
    await database.collection<UserDocument>("users").updateOne(
      { $or: [{ _id: user._id }, { id: subject }] },
      { $set: { role: "buyer" } },
    );
    user.role = "buyer";
  }
  if (user.status !== undefined && user.status !== "active") {
    throw new AppError("This account is not active.", 403);
  }
  if (!["admin", "seller", "buyer"].includes(user.role)) {
    throw new AppError("Account role is not recognized.", 403);
  }

  request.user = user;
  next();
});
