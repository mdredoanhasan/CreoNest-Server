import app from "./app";
import { getDatabase } from "./config/db";
import { env } from "./config/env";

async function startServer() {
  await getDatabase();
  console.log("MongoDB connected and indexes are ready.");

  const server = app.listen(env.PORT, () => {
    console.log(`PixelMart API listening on port ${env.PORT}`);
  });
  const shutdown = () => {
    server.close(() => {
      console.log("PixelMart API server closed.");
      process.exit(0);
    });
  };

  process.once("SIGINT", shutdown);
  process.once("SIGTERM", shutdown);
}

if (require.main === module) {
  startServer().catch((error: unknown) => {
    console.error("MongoDB initialization failed; the API server did not start.", error);
    process.exitCode = 1;
  });
}

export default app;
