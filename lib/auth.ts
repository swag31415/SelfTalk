import NextAuth from "next-auth";
import type { Adapter } from "next-auth/adapters";
import Google from "next-auth/providers/google";
import { DrizzleAdapter } from "@auth/drizzle-adapter";
import { checkSignIn } from "@/lib/access";
import { db, exclusive } from "@/lib/db";
import { users, accounts, sessions, verificationTokens } from "@/lib/db/schema";

/** Sends Auth.js's database calls through the same queue as journal writes. */
function queued(adapter: Adapter): Adapter {
  return Object.fromEntries(Object.entries(adapter).map(([name, method]) => [
    name,
    typeof method === "function" ? (...args: unknown[]) => exclusive(async () => (method as (...args: unknown[]) => unknown)(...args)) : method,
  ])) as Adapter;
}

// Built per request: the adapter inspects the database, which `next build` does not have.
export const { handlers, signIn, signOut, auth } = NextAuth(() => ({
  adapter: queued(DrizzleAdapter(db, { usersTable: users, accountsTable: accounts, sessionsTable: sessions, verificationTokensTable: verificationTokens })),
  providers: [Google],
  callbacks: { signIn: ({ user, profile }) => checkSignIn(user.email, profile?.email_verified) },
}));
