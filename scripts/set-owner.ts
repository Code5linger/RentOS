// Creates the owner login, or changes its email and password, and signs out every session.
// On an empty database it can also create the building, so the app can start without sample data:
//
//   pnpm owner:set --email you@example.com --password "a long passphrase" [--name "Your name"] [--building "Building name"]
//
// OWNER_EMAIL / OWNER_PASSWORD work in place of the flags.
import { randomBytes, scryptSync } from "node:crypto";
import { parseArgs } from "node:util";
import { PrismaClient } from "@prisma/client";
import { CATEGORIES } from "../src/sample/nirala";

function fail(msg: string): never {
  console.error(msg);
  process.exit(1);
}

let values: { email?: string; password?: string; name?: string; building?: string };
try {
  ({ values } = parseArgs({
    options: { email: { type: "string" }, password: { type: "string" }, name: { type: "string" }, building: { type: "string" } },
  }));
} catch (e) {
  fail(
    `${e instanceof Error ? e.message : String(e)}\n` +
      "The flags are --email, --password, --name and --building. A value that starts with \"-\" must be written as --password=\"-...\",\n" +
      "or set OWNER_EMAIL and OWNER_PASSWORD as environment variables instead of using the flags.",
  );
}
const email = (values.email ?? process.env.OWNER_EMAIL ?? "").trim().toLowerCase();
const password = values.password ?? process.env.OWNER_PASSWORD ?? "";
if (!/^\S+@\S+\.\S+$/.test(email)) fail("Give the owner's email: --email you@example.com");
if (password.length < 10) fail('Give a password of at least 10 characters: --password "..."');

const salt = randomBytes(16);
const passwordHash = `scrypt$${salt.toString("base64")}$${scryptSync(password, salt, 64).toString("base64")}`;
const db = new PrismaClient();

async function main() {
  const owner = await db.user.findFirst({ where: { role: "OWNER" }, orderBy: { createdAt: "asc" } });
  const name = values.name ?? owner?.name ?? "Owner";
  const user = owner
    ? await db.user.update({ where: { id: owner.id }, data: { email, name, passwordHash } })
    : await db.user.create({ data: { email, name, passwordHash, role: "OWNER" } });
  const signedOut = await db.session.deleteMany({ where: { userId: user.id } });
  console.log(`${owner ? "Updated" : "Created"} owner ${email}. ${signedOut.count} session(s) signed out.`);

  if (!(await db.property.count())) {
    if (!values.building) fail('No building yet. Run again with --building "Building name" to create it.');
    const p = await db.property.create({ data: { name: values.building.trim() } });
    await db.expenseCategory.createMany({ data: CATEGORIES.map((c, i) => ({ propertyId: p.id, name: c, sortOrder: i })) });
    await db.auditLog.create({
      data: { propertyId: p.id, actorId: user.id, action: "property.create", entity: "Property", entityId: p.id, summary: `Created ${p.name}` },
    });
    console.log(`Created ${p.name}. Add flats, meters and the electricity rate in Settings.`);
  }
}

main()
  .catch((e) => fail(e instanceof Error ? e.message : String(e)))
  .finally(() => db.$disconnect());
