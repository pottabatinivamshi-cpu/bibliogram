import { createContext, useCallback, useContext, useEffect, useMemo, useState, type ReactNode } from "react";

import { api, type Account, type Role, type User } from "@/lib/api";
import { authClient, authMessage } from "@/lib/authClient";

export type SignUpBody = {
  email: string;
  username: string;
  password: string;
  displayName: string;
  role: Role;
  favouriteGenres: string[];
};

type Auth = {
  user: User | null;
  account: Account | null; // email and whether one is still needed (only for the signed-in person)
  ready: boolean; // false until the saved session has been checked
  // username or email, and password
  signIn: (identifier: string, password: string) => Promise<void>;
  // creates the account. Signed in at once when the gateway doesn't ask for email confirmation (signedIn: true);
  // otherwise a confirmation link is emailed and the person signs in after opening it
  signUp: (body: SignUpBody) => Promise<{ signedIn: boolean }>;
  signOut: () => Promise<void>;
  refresh: () => Promise<void>;
  setUser: (user: User) => void;
};

const AuthContext = createContext<Auth | null>(null);

// Errors from Better Auth come back as { error }, not thrown
function check<T>(res: { data: T | null; error: { message?: string; code?: string; status?: number } | null }): T {
  if (res.error) {
    const err = new Error(authMessage(res.error)) as Error & { code?: string };
    err.code = res.error.code;
    throw err;
  }
  return res.data as T;
}

// Creates the account; true if the gateway also signed the person in (when email confirmation is off).
// role and favouriteGenres are extra account fields the gateway accepts (auth.mjs, additionalFields).
// No callbackURL: with one, the client reloads the page after signing up; a confirmation link (when those are
// on) gets the app's address from the gateway.
async function createAccount(body: SignUpBody): Promise<boolean> {
  const request = {
    email: body.email.trim().toLowerCase(),
    password: body.password,
    name: body.displayName.trim() || body.username,
    username: body.username.trim().toLowerCase(),
    role: body.role,
    favouriteGenres: body.favouriteGenres,
  } as Parameters<typeof authClient.signUp.email>[0];
  return Boolean(check(await authClient.signUp.email(request))?.token);
}

export function AuthProvider({ children }: { children: ReactNode }) {
  const [user, setUser] = useState<User | null>(null);
  const [account, setAccount] = useState<Account | null>(null);
  const [ready, setReady] = useState(false);

  // The signed-in person, as the gateway sees them (null when signed out or the session ended)
  const refresh = useCallback(async () => {
    try {
      const me = await api.me();
      setUser(me.user);
      setAccount(me.account);
    } catch {
      setUser(null);
      setAccount(null);
    }
  }, []);

  // on start: is there still a valid session?
  useEffect(() => {
    let live = true;
    api
      .me()
      .then((me) => live && (setUser(me.user), setAccount(me.account)))
      .catch(() => {})
      .finally(() => live && setReady(true));
    return () => {
      live = false;
    };
  }, []);

  const signIn = useCallback(
    async (identifier: string, password: string) => {
      const id = identifier.trim();
      // no callbackURL here: with one, the client reloads the page to it after signing in. A fresh
      // confirmation link (email not confirmed yet) gets the app's address from the gateway instead.
      check(
        id.includes("@")
          ? await authClient.signIn.email({ email: id.toLowerCase(), password })
          : await authClient.signIn.username({ username: id.toLowerCase(), password })
      );
      await refresh();
    },
    [refresh]
  );

  const signUp = useCallback(
    async (body: SignUpBody) => {
      const signedIn = await createAccount(body);
      if (signedIn) await refresh();
      return { signedIn };
    },
    [refresh]
  );

  const signOut = useCallback(async () => {
    await authClient.signOut().catch(() => {});
    setUser(null);
    setAccount(null);
  }, []);

  const value = useMemo(
    () => ({ user, account, ready, signIn, signUp, signOut, refresh, setUser }),
    [user, account, ready, signIn, signUp, signOut, refresh]
  );
  return <AuthContext.Provider value={value}>{children}</AuthContext.Provider>;
}

export function useAuth() {
  const auth = useContext(AuthContext);
  if (!auth) throw new Error("useAuth must be used inside AuthProvider");
  return auth;
}
