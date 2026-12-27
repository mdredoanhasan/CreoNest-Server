import { env } from "./config/env";
import { connectToDatabase } from "./config/db";

async function createAuth() {
  const [{ betterAuth }, { mongodbAdapter }, { jwt }] = await Promise.all([
    import("better-auth"),
    import("better-auth/adapters/mongodb"),
    import("better-auth/plugins"),
  ]);
  const client = await connectToDatabase();
  return betterAuth({
    baseURL: env.BETTER_AUTH_URL,
    secret: env.BETTER_AUTH_SECRET,
    database: mongodbAdapter(client.db("pixelmart"), { client }),
    trustedOrigins: [env.CLIENT_URL],
    emailAndPassword: {
      enabled: true,
      minPasswordLength: 6,
      requireEmailVerification: false,
    },
    ...(env.GOOGLE_CLIENT_ID && env.GOOGLE_CLIENT_SECRET ? {
      socialProviders: {
        google: {
          clientId: env.GOOGLE_CLIENT_ID,
          clientSecret: env.GOOGLE_CLIENT_SECRET,
        },
      },
    } : {}),
    user: {
      modelName: "users",
      additionalFields: {
        role: {
          type: "string",
          required: false,
          input: false,
          defaultValue: "buyer",
        },
        status: {
          type: "string",
          required: false,
          input: false,
          defaultValue: "active",
        },
      },
    },
    session: { modelName: "sessions" },
    account: { modelName: "accounts" },
    verification: { modelName: "verifications" },
    plugins: [jwt()],
  });
}

let authPromise: ReturnType<typeof createAuth> | undefined;

export function getAuth() {
  authPromise ??= createAuth();
  return authPromise;
}
