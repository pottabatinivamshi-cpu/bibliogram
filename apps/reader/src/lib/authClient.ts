import { Platform } from "react-native";
import * as SecureStore from "expo-secure-store";
import { expoClient } from "@better-auth/expo/client";
import { usernameClient } from "better-auth/client/plugins";
import { createAuthClient } from "better-auth/react";

import { API_URL } from "@/lib/api-url";

// Sign-in, sign-up, passwords and sessions (Better Auth, served by the gateway under /api/auth).
//  - web: the session is an httpOnly cookie that page scripts cannot read; the browser sends it to the gateway
//  - phone: the session is kept in the device's encrypted keychain (expo-secure-store) and sent as a Cookie header
export const isWeb = Platform.OS === "web";

export const authClient = createAuthClient({
  baseURL: `${API_URL}/api/auth`,
  fetchOptions: isWeb ? { credentials: "include" } : undefined,
  plugins: [
    usernameClient(),
    expoClient({ scheme: "bibliogram", storagePrefix: "bibliogram", storage: SecureStore }),
  ],
});

// Headers that sign a request to the gateway's own API (/me, likes, posts, chat): nothing on the web (the
// cookie goes by itself), the stored session cookie on a phone
export async function sessionHeaders(): Promise<Record<string, string>> {
  if (isWeb) return {};
  const cookie = await authClient.getCookie();
  return cookie ? { Cookie: cookie } : {};
}

// Where links in emails send people back to (the web app, or the phone app through its scheme)
export const APP_LINK = isWeb && typeof window !== "undefined" ? window.location.origin : "bibliogram://";

// A Better Auth error as one readable sentence
export function authMessage(error: { message?: string; code?: string; status?: number } | null | undefined): string {
  if (!error) return "Something went wrong. Please try again.";
  switch (error.code) {
    case "INVALID_USERNAME_OR_PASSWORD":
    case "INVALID_EMAIL_OR_PASSWORD":
      return "Wrong username, email or password.";
    case "EMAIL_NOT_VERIFIED":
      return "Please confirm your email first. We've sent you a new link.";
    case "USERNAME_IS_ALREADY_TAKEN":
    case "USERNAME_IS_ALREADY_TAKEN_PLEASE_TRY_ANOTHER":
      return "That username is taken.";
    case "USER_ALREADY_EXISTS":
    case "USER_ALREADY_EXISTS_USE_ANOTHER_EMAIL":
      return "An account with this email already exists. Sign in, or reset your password.";
    case "INVALID_USERNAME":
      return "Username: 3–20 lowercase letters, numbers or _.";
    case "INVALID_TOKEN":
      return "This link has expired or was already used. Ask for a new one.";
  }
  if (error.status === 429) return error.message || "Too many attempts. Please wait a minute and try again.";
  return error.message || "Something went wrong. Please try again.";
}
