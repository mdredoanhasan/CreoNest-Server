import { getDatabase, connectToDatabase } from "../config/db";
import type { UserDocument } from "../types";

async function promoteUser() {
  const email = process.argv[2]?.trim().toLowerCase();
  if (!email) throw new Error("Provide the registered account email: npm run make-admin -- user@example.com");

  const database = await getDatabase();
  const result = await database.collection<UserDocument>("users").updateOne(
    { email },
    { $set: { role: "admin" } },
  );
  if (result.matchedCount !== 1) throw new Error(`No account was found for ${email}.`);
  console.log(`Administrator role granted to ${email}.`);
}

promoteUser()
  .catch((error: unknown) => {
    console.error("Admin promotion failed.", error);
    process.exitCode = 1;
  })
  .finally(async () => {
    const client = await connectToDatabase().catch(() => undefined);
    if (client) await client.close();
  });
