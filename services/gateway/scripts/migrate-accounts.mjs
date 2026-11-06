// One-off: moves accounts made with the old sign-in (users.passwordHash, bcrypt) to Better Auth.
//
//   node scripts/migrate-accounts.mjs            show what would change
//   node scripts/migrate-accounts.mjs --apply    back up `users`, then migrate
//
// Safe to run again: accounts that already have a Better Auth login are skipped.
// For each old account:
//   - the bcrypt hash moves, unchanged, to `accounts` (providerId "credential"), so the same password keeps
//     working; it is replaced by a scrypt hash the first time the person signs in (auth.mjs)
//   - old accounts never gave an email, so they get a placeholder (<username>@legacy.bibliogram.invalid, a
//     domain that cannot receive mail) and needsEmail: true; the app asks them to add a real one, which they
//     confirm through a link sent to that address
//   - emailVerified is true only so the existing person can still sign in (new accounts must verify);
//     it is about the placeholder, which is never used to send anything
import "dotenv/config";
import { MongoClient } from "mongodb";

const NO_EMAIL_DOMAIN = "legacy.bibliogram.invalid";
const apply = process.argv.includes("--apply");

const client = await MongoClient.connect(process.env.USERS_MONGO_URI || "mongodb://127.0.0.1:27017");
const db = client.db(process.env.USERS_DB || "bibliogram_users");
const users = db.collection("users");
const accounts = db.collection("accounts");

const old = await users.find({ passwordHash: { $exists: true } }).toArray();
console.log(`${old.length} account(s) from the old sign-in`);
if (!old.length || !apply) {
  for (const u of old) console.log(`  @${u.username}`);
  if (old.length) console.log("\nNothing changed. Run with --apply to migrate.");
  await client.close();
  process.exit(0);
}

const backup = `users_backup_${new Date().toISOString().slice(0, 10).replaceAll("-", "")}`;
await users.aggregate([{ $match: {} }, { $out: backup }]).toArray();
console.log(`Backed up users → ${backup}`);

for (const u of old) {
  const now = new Date();
  const hasLogin = await accounts.countDocuments({ userId: u._id, providerId: "credential" });
  if (!hasLogin) {
    await accounts.insertOne({
      userId: u._id,
      accountId: String(u._id),
      providerId: "credential",
      password: u.passwordHash,
      createdAt: u.createdAt || now,
      updatedAt: now,
    });
  }
  await users.updateOne(
    { _id: u._id },
    {
      $set: {
        email: u.email || `${u.username}@${NO_EMAIL_DOMAIN}`,
        emailVerified: true,
        needsEmail: !u.email,
        displayUsername: u.displayUsername || u.username,
        image: u.image ?? null,
        updatedAt: now,
      },
      $unset: { passwordHash: "" },
    }
  );
  console.log(`  @${u.username}: migrated${hasLogin ? " (login already existed)" : ""}`);
}
await users.createIndex({ email: 1 }, { unique: true, sparse: true });
console.log("Done.");
await client.close();
