import mongoose from "mongoose";
import { log } from "../lib/log";

/**
 * Lazy mongoose connection. Fail-fast at boot (5s timeout). Subsequent
 * imports of mongoose models share this connection automatically.
 */
export async function connectMongo(url: string): Promise<void> {
  if (mongoose.connection.readyState === 1) return; // already connected
  log.info("Mongo", `connecting to ${url.replace(/:\/\/[^@]+@/, "://***@")}`);
  await mongoose.connect(url, {
    serverSelectionTimeoutMS: 5_000,
    connectTimeoutMS: 5_000,
    // We don't need command buffering — if we're disconnected, fail fast
    // so the caller can decide whether to retry.
    bufferCommands: false,
  });
  // Sanity ping. mongoose.connect resolves before the server is verified
  // reachable in some configurations.
  await mongoose.connection.db?.admin().ping();
  log.info(
    "Mongo",
    `connected, db=${mongoose.connection.db?.databaseName ?? "(unknown)"}`,
  );
}

export async function closeMongo(): Promise<void> {
  if (mongoose.connection.readyState !== 0) {
    await mongoose.disconnect();
    log.info("Mongo", "closed");
  }
}
