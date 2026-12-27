import { z } from "zod";
import { AppError } from "./AppError";

export function parseInput<T extends z.ZodType>(schema: T, input: unknown): z.infer<T> {
  const result = schema.safeParse(input);
  if (!result.success) {
    throw new AppError(result.error.issues.map((issue) => issue.message).join(" "), 400);
  }
  return result.data;
}
