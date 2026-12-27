import "dotenv/config";
import { z } from "zod";

const envSchema = z.object({
  PORT: z.coerce.number().int().positive().default(5000),
  NODE_ENV: z.enum(["development", "test", "production"]).default("development"),
  CLIENT_URL: z.string().url(),
  BETTER_AUTH_URL: z.string().url(),
  BETTER_AUTH_SECRET: z.string().min(32),
  MONGODB_URI: z.string().min(1),
  IMGBB_API_KEY: z.string().trim().min(1),
  BETTER_AUTH_JWKS_URL: z.string().url(),
  GOOGLE_CLIENT_ID: z.string().optional(),
  GOOGLE_CLIENT_SECRET: z.string().optional(),
  STRIPE_SECRET_KEY: z.string().min(1),
  STRIPE_WEBHOOK_SECRET: z.string().min(1).optional(),
  GIMINI_SECRET_KEY: z.string().trim().min(1),
  GEMINI_MODEL: z.string().trim().min(1).default("gemini-3.5-flash-lite"),
}).superRefine((value, context) => {
  if (Boolean(value.GOOGLE_CLIENT_ID) !== Boolean(value.GOOGLE_CLIENT_SECRET)) {
    context.addIssue({
      code: "custom",
      path: ["GOOGLE_CLIENT_SECRET"],
      message: "Google OAuth client ID and secret must be configured together.",
    });
  }
});

const parsedEnv = envSchema.safeParse(process.env);
if (!parsedEnv.success) {
  const missing = parsedEnv.error.issues.map((issue) => issue.path.join("."));
  throw new Error(`Invalid environment configuration: ${missing.join(", ")}`);
}

export const env = parsedEnv.data;
