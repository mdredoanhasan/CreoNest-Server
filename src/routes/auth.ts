import type { RequestHandler } from "express";
import { getAuth } from "../auth";

export const betterAuthHandler: RequestHandler = (request, response, next) => {
  void Promise.all([getAuth(), import("better-auth/node")])
    .then(([auth, { toNodeHandler }]) => toNodeHandler(auth)(request, response))
    .catch(next);
};
