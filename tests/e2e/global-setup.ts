import { execSync } from "node:child_process";
import { PrismaClient } from "@prisma/client";

const TEST_DB = process.env.E2E_DATABASE_URL ?? "postgresql://rentos:rentos@localhost:5433/rentos_test";

/** Fresh schema + sample data in the dedicated test database. Refuses any other database. */
export default async function globalSetup() {
  if (!/\/rentos_test(\?|$)/.test(TEST_DB)) throw new Error("E2E tests only run against a database named rentos_test.");
  const db = new PrismaClient({ datasources: { db: { url: TEST_DB } } });
  await db.$executeRawUnsafe("DROP SCHEMA IF EXISTS public CASCADE");
  await db.$executeRawUnsafe("CREATE SCHEMA public");
  await db.$disconnect();
  const env = { ...process.env, DATABASE_URL: TEST_DB };
  execSync("node node_modules/prisma/build/index.js migrate deploy", { env, stdio: "inherit" });
  execSync("node node_modules/tsx/dist/cli.mjs prisma/seed.ts", { env, stdio: "inherit" });
}
