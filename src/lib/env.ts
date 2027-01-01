/** Reads a required setting, and refuses to run with a placeholder secret. */
export function env(name: string): string {
  const value = process.env[name];
  if (!value || value === "replace-me") throw new Error(`Set ${name} in your environment`);
  return value;
}

/** The app's own address. Vercel provides it, so NEXTAUTH_URL is only needed elsewhere. */
export function appUrl(): string {
  const onVercel = process.env.VERCEL_PROJECT_PRODUCTION_URL;
  if (!process.env.NEXTAUTH_URL && onVercel) return `https://${onVercel}`;
  return env("NEXTAUTH_URL").replace(/\/$/, "");
}
