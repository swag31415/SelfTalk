/**
 * Who may use this server. ACCESS_MODE=open (the default) lets in any Google account.
 * ACCESS_MODE=allowlist lets in only the addresses in ALLOWED_EMAILS, and also applies to
 * people who are already signed in. An unknown mode refuses everyone; scripts/migrate.mjs
 * stops the app from starting with one.
 */
export function isInvited(email: string | null | undefined) {
  const mode = process.env.ACCESS_MODE || "open";
  if (mode === "open") return true;
  if (mode !== "allowlist" || !email) return false;
  return (process.env.ALLOWED_EMAILS ?? "").split(/[\s,]+/).some((entry) => entry.toLowerCase() === email.toLowerCase());
}

/** The Auth.js signIn callback: refused accounts return to the app, and no account row is created. */
export function checkSignIn(email: string | null | undefined, verified: unknown) {
  const strict = (process.env.ACCESS_MODE || "open") !== "open";
  return isInvited(email) && !(strict && verified === false) ? true : "/?error=not_invited";
}
