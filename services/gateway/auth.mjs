// Accounts and sign-in, with Better Auth (https://www.better-auth.com), stored in the users database.
//
// Everything lives under /api/auth/* (Better Auth's own routes), for example:
//   POST /api/auth/sign-up/email          { email, password, name, username, role, favouriteGenres }
//   POST /api/auth/sign-in/username       { username, password }     or  /sign-in/email { email, password }
//   POST /api/auth/sign-out
//   GET  /api/auth/get-session
//   POST /api/auth/request-password-reset { email, redirectTo }   →  email with a link, valid 30 minutes
//   POST /api/auth/reset-password         { newPassword, token }
//   GET  /api/auth/list-sessions,  POST /api/auth/revoke-session, /revoke-other-sessions
//   POST /api/auth/change-email           { newEmail }  (accounts from before email existed add theirs here)
//
// Security:
//   - passwords: scrypt (Better Auth's default); old bcrypt hashes still work and are upgraded on the next sign-in
//   - weak passwords are refused (zxcvbn score below 3), and so are passwords known from data breaches
//     (Have I Been Pwned; only 5 characters of the password's SHA-1 leave the server)
//   - email must be verified before signing in
//   - rate limits per IP address, plus a lock on an account after 8 wrong passwords in 15 minutes
//   - sessions live in the database (7 days, renewed while used) and can be revoked from any device;
//     the web app keeps the session in an httpOnly cookie that page scripts cannot read
import crypto from "node:crypto";

import { expo } from "@better-auth/expo";
import zxcvbnCore from "@zxcvbn-ts/core";
import zxcvbnCommon from "@zxcvbn-ts/language-common";
import zxcvbnEn from "@zxcvbn-ts/language-en";
import bcrypt from "bcryptjs";
import { betterAuth } from "better-auth";
import { mongodbAdapter } from "better-auth/adapters/mongodb";
import { APIError, createAuthMiddleware } from "better-auth/api";
import { hashPassword, verifyPassword } from "better-auth/crypto";
import { fromNodeHeaders, toNodeHandler } from "better-auth/node";
import { username } from "better-auth/plugins";

import { sendEmail } from "./email.mjs";

export const ROLES = ["reader", "author"];
export const USERNAME = /^[a-z0-9_]{3,20}$/;
const RESERVED = new Set(["admin", "administrator", "root", "support", "bibliogram", "moderator", "system", "api", "me"]);
// Accounts made before sign-up asked for an email get a placeholder on this domain (".invalid" never receives mail)
export const NO_EMAIL_DOMAIN = "legacy.bibliogram.invalid";

const LOCK_AFTER = 8;               // wrong passwords for one account...
const LOCK_WINDOW_MS = 15 * 60e3;   // ...within this time lock it for the rest of the window
const MIN_STRENGTH = 3;             // zxcvbn 0-4: 3 = "safely unguessable" for online attacks

const strength = new zxcvbnCore.ZxcvbnFactory({
  dictionary: { ...zxcvbnCommon.dictionary, ...zxcvbnEn.dictionary },
  graphs: zxcvbnCommon.adjacencyGraphs,
  translations: zxcvbnEn.translations,
});

const list = (v, fallback) => (v || fallback).split(",").map((s) => s.trim()).filter(Boolean);

export function cleanGenres(g) {
  return Array.isArray(g)
    ? [...new Set(g.filter((x) => typeof x === "string").map((x) => x.trim()).filter(Boolean))].slice(0, 12)
    : [];
}

// Have I Been Pwned "range" API: only the first 5 characters of the SHA-1 are sent. If the service cannot be
// reached the password is still checked for strength, so sign-up keeps working offline.
async function timesBreached(password) {
  const sha1 = crypto.createHash("sha1").update(password).digest("hex").toUpperCase();
  try {
    const res = await fetch(`https://api.pwnedpasswords.com/range/${sha1.slice(0, 5)}`, {
      headers: { "Add-Padding": "true", "User-Agent": "Bibliogram password check" },
      signal: AbortSignal.timeout(4000),
    });
    if (!res.ok) return 0;
    const line = (await res.text()).split("\n").find((l) => l.startsWith(sha1.slice(5)));
    return line ? Number(line.split(":")[1]) || 0 : 0;
  } catch {
    console.warn("⚠️  Password breach check unavailable; strength check only");
    return 0;
  }
}

// The first problem with a new password, or null. { breachCheck: false } skips the network call (live meter).
export async function passwordScore(password, hints = []) {
  if (typeof password !== "string" || !password) return 0;
  return (await strength.check(password.slice(0, 128), hints.filter(Boolean).map(String))).score;
}

export async function passwordProblem(password, hints = [], { breachCheck = true } = {}) {
  if (typeof password !== "string" || password.length < 10) return "Use at least 10 characters.";
  if (password.length > 128) return "Use at most 128 characters.";
  const result = await strength.check(password, hints.filter(Boolean).map(String));
  if (result.score < MIN_STRENGTH) {
    return result.feedback.warning || "This password is too easy to guess. Add more words or characters.";
  }
  if (breachCheck && (await timesBreached(password)) > 0) {
    return "This password has appeared in a data breach. Please choose a different one.";
  }
  return null;
}

export function createAuth({ usersDb, usersClient }) {
  const appUrl = process.env.APP_URL || "http://localhost:8081";
  const origins = list(process.env.APP_ORIGINS, "http://localhost:8081,http://127.0.0.1:8081");
  const dev = process.env.NODE_ENV !== "production";
  // REQUIRE_EMAIL_VERIFICATION=false (a closed demo, before emails can reach everyone): accounts work right after
  // sign-up, no confirmation email is sent, and emails show as "not confirmed". Switch it back on later: people who
  // never confirmed then get a link the next time they sign in.
  const verifyEmail = process.env.REQUIRE_EMAIL_VERIFICATION !== "false";
  if (!verifyEmail) console.warn("⚠️  Email confirmation is OFF (REQUIRE_EMAIL_VERIFICATION=false)");
  const failures = usersDb.collection("login_failures");
  failures.createIndex({ key: 1 }, { unique: true });
  failures.createIndex({ firstAt: 1 }, { expireAfterSeconds: LOCK_WINDOW_MS / 1000 });

  const signInKey = (body) => String(body?.username || body?.email || "").trim().toLowerCase();

  const auth = betterAuth({
    appName: "Bibliogram",
    secret: process.env.BETTER_AUTH_SECRET,
    baseURL: process.env.BETTER_AUTH_URL || `http://localhost:${process.env.PORT || 4000}`,
    basePath: "/api/auth",
    // the transactions need a replica set; a single local server works without them
    database: mongodbAdapter(usersDb, process.env.MONGO_REPLICA_SET === "true" ? { client: usersClient } : undefined),
    trustedOrigins: [
      ...origins,
      "bibliogram://",
      ...(dev
        ? ["exp://", "exp://**", "http://localhost:*", "http://127.0.0.1:*", "http://192.168.*.*:*", "http://10.*.*.*:*"]
        : []),
    ],

    user: {
      modelName: "users",
      fields: { name: "displayName" },
      additionalFields: {
        role: { type: "string", required: false, defaultValue: "reader", input: true },
        favouriteGenres: { type: "string[]", required: false, defaultValue: [], input: true },
        bio: { type: "string", required: false, defaultValue: "", input: false },
        avatarVersion: { type: "number", required: false, input: false },
        needsEmail: { type: "boolean", required: false, defaultValue: false, input: false },
      },
      changeEmail: { enabled: true, updateEmailWithoutVerification: !verifyEmail },
    },
    session: {
      modelName: "sessions",
      expiresIn: 60 * 60 * 24 * 7, // a week...
      updateAge: 60 * 60 * 24,     // ...renewed at most once a day while the app is used
    },
    account: { modelName: "accounts" },
    verification: { modelName: "verifications" },

    emailAndPassword: {
      enabled: true,
      minPasswordLength: 10,
      maxPasswordLength: 128,
      requireEmailVerification: verifyEmail,
      autoSignIn: !verifyEmail, // without confirmation, signing up also signs in
      resetPasswordTokenExpiresIn: 30 * 60,
      revokeSessionsOnPasswordReset: true,
      password: {
        hash: (password) => hashPassword(password),
        // accounts from before Better Auth have bcrypt hashes ("$2a$..."); they are replaced after sign-in
        verify: ({ hash, password }) =>
          hash.startsWith("$2") ? bcrypt.compare(password, hash) : verifyPassword({ hash, password }),
      },
      sendResetPassword: async ({ user, url }) => {
        void sendEmail({
          to: user.email,
          subject: "Reset your Bibliogram password",
          text: `Hi ${user.name},\n\nSomeone (hopefully you) asked to reset your Bibliogram password. ` +
            `Open this link within 30 minutes to choose a new one:\n\n${url}\n\n` +
            "If it wasn't you, ignore this email: your password stays the same.",
        });
      },
    },
    emailVerification: {
      sendOnSignUp: verifyEmail,
      sendOnSignIn: verifyEmail,
      autoSignInAfterVerification: true,
      expiresIn: 60 * 60 * 24,
      sendVerificationEmail: async ({ user, url: link }) => {
        // a link asked for without an app address (e.g. sign-in before confirming) leads to the app's home
        const url = new URL(link);
        const back = url.searchParams.get("callbackURL");
        if (!back || back.startsWith("/")) url.searchParams.set("callbackURL", `${appUrl}${back && back !== "/" ? back : "/"}`);
        void sendEmail({
          to: user.email,
          subject: "Confirm your email for Bibliogram",
          text: `Hi ${user.name},\n\nPlease confirm that this email address belongs to your Bibliogram account ` +
            `(@${user.username}) with this link, valid for 24 hours:\n\n${url}\n\n` +
            "If you didn't ask for this, you can ignore this email.",
        });
      },
    },

    rateLimit: {
      enabled: true,
      storage: "database",
      modelName: "rate_limits",
      window: 60,
      max: 100,
      customRules: {
        "/sign-in/email": { window: 60, max: 5 },
        "/sign-in/username": { window: 60, max: 5 },
        "/sign-up/email": { window: 60 * 60, max: 10 },
        "/request-password-reset": { window: 60 * 60, max: 5 },
        "/send-verification-email": { window: 60 * 60, max: 5 },
        "/change-email": { window: 60 * 60, max: 5 },
        "/is-username-available": { window: 60, max: 30 },
      },
    },

    advanced: {
      cookiePrefix: "bibliogram",
      useSecureCookies: !dev,
      // App and API on different sites (for example two different domains when deployed): cookies must be
      // SameSite=None; Secure. On localhost (8081 → 4000) they are the same site, so Lax works.
      ...(process.env.CROSS_SITE_COOKIES === "true"
        ? { defaultCookieAttributes: { sameSite: "none", secure: true } }
        : {}),
      ipAddress: { ipAddressHeaders: list(process.env.IP_HEADERS, "x-forwarded-for") },
    },

    databaseHooks: {
      user: {
        create: {
          before: async (user) => {
            if (!ROLES.includes(user.role || "reader")) throw new APIError("BAD_REQUEST", { message: "Choose reader or author." });
            return {
              data: {
                ...user,
                name: String(user.name || user.username || "").trim().slice(0, 40),
                role: user.role || "reader",
                favouriteGenres: cleanGenres(user.favouriteGenres),
                bio: "",
                needsEmail: false,
              },
            };
          },
        },
      },
    },

    hooks: {
      before: createAuthMiddleware(async (ctx) => {
        // locked account: too many wrong passwords recently
        if (ctx.path === "/sign-in/username" || ctx.path === "/sign-in/email") {
          const key = signInKey(ctx.body);
          const f = key && (await failures.findOne({ key }));
          if (f && f.count >= LOCK_AFTER && Date.now() - f.firstAt.getTime() < LOCK_WINDOW_MS) {
            const minutes = Math.ceil((LOCK_WINDOW_MS - (Date.now() - f.firstAt.getTime())) / 60e3);
            throw new APIError("TOO_MANY_REQUESTS", {
              message: `Too many wrong passwords. Try again in ${minutes} minute${minutes === 1 ? "" : "s"}, or reset your password.`,
            });
          }
        }
        // new passwords must be strong and not known from breaches
        const newPassword =
          ctx.path === "/sign-up/email" ? ctx.body?.password
          : ctx.path === "/reset-password" || ctx.path === "/change-password" ? ctx.body?.newPassword
          : null;
        if (newPassword != null) {
          const hints = [ctx.body?.username, ctx.body?.email, ctx.body?.name, "bibliogram"];
          const problem = await passwordProblem(newPassword, hints);
          if (problem) throw new APIError("BAD_REQUEST", { message: problem, code: "WEAK_PASSWORD" });
        }
        if (ctx.path === "/sign-up/email") {
          if (!ROLES.includes(ctx.body?.role || "reader")) {
            throw new APIError("BAD_REQUEST", { message: "Choose reader or author." });
          }
          if (String(ctx.body?.email || "").toLowerCase().endsWith(`@${NO_EMAIL_DOMAIN}`)) {
            throw new APIError("BAD_REQUEST", { message: "Use your real email address." });
          }
        }
      }),
      after: createAuthMiddleware(async (ctx) => {
        if (ctx.path !== "/sign-in/username" && ctx.path !== "/sign-in/email") return;
        const key = signInKey(ctx.body);
        const ok = ctx.context.newSession;
        if (!key) return;
        if (!ok) {
          // count only wrong passwords, not "verify your email first"
          const code = ctx.context.returned?.body?.code;
          if (code === "INVALID_USERNAME_OR_PASSWORD" || code === "INVALID_EMAIL_OR_PASSWORD") {
            await failures.updateOne({ key }, { $inc: { count: 1 }, $setOnInsert: { firstAt: new Date() } }, { upsert: true });
          }
          return;
        }
        await failures.deleteOne({ key });
        // upgrade an old bcrypt hash now that the password is known to be right
        const userId = ctx.context.newSession.user.id;
        const account = (await ctx.context.internalAdapter.findAccounts(userId)).find((a) => a.providerId === "credential");
        if (account?.password?.startsWith("$2") && typeof ctx.body?.password === "string") {
          await ctx.context.internalAdapter.updatePassword(userId, await hashPassword(ctx.body.password));
        }
      }),
    },

    plugins: [
      username({
        minUsernameLength: 3,
        maxUsernameLength: 20,
        // checked in lowercase (usernames are stored lowercase), so "Vamshi_Reads" signs in as vamshi_reads
        usernameValidator: (name) => USERNAME.test(name.toLowerCase()) && !RESERVED.has(name.toLowerCase()),
      }),
      expo(),
    ],
  });

  return {
    auth,
    appUrl,
    origins,
    handler: toNodeHandler(auth),
    // the signed-in session for a request's headers (cookie from the web app, or the Cookie header the phone app
    // sends), or null
    getSession: (nodeHeaders) => auth.api.getSession({ headers: fromNodeHeaders(nodeHeaders) }),
  };
}
