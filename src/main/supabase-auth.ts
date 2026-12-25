export type SupabaseAuthSession = {
  access_token: string;
  refresh_token: string;
  expires_at: number;
};
export type SupabaseAuthUser = { id: string; email: string | null };
export type SupabaseAuthOperation = "signIn" | "signUp" | "refresh" | "signOut" | "exchangeCode";
import { createHash, randomBytes } from "node:crypto";
export type SupabasePkcePair = { verifier: string; challenge: string };
export function createSupabasePkcePair(): SupabasePkcePair {
  const verifier = randomBytes(32).toString("base64url");
  const challenge = createHash("sha256").update(verifier, "ascii").digest("base64url");
  return { verifier, challenge };
}
const OAUTH_PROVIDERS = new Set(["apple","azure","bitbucket","discord","facebook","figma","github","gitlab","google","kakao","keycloak","linkedin_oidc","notion","slack_oidc","snapchat","spotify","twitch","twitter","workos","zoom"]);
export function createSupabaseOAuthUrl(secrets: Record<string,string>, provider: string, redirectTo: string, codeChallenge: string): string {
  const { url } = config(secrets);
  if (!OAUTH_PROVIDERS.has(provider) || !/^[A-Za-z0-9_-]{43}$/.test(codeChallenge)) throw new Error("Unsupported OAuth provider or invalid PKCE challenge.");
  const redirect = new URL(redirectTo);
  if (redirect.protocol !== "zstudio:" || redirect.hostname !== "auth" || redirect.pathname !== "/callback" || redirect.username || redirect.password || redirect.port || redirect.hash) throw new Error("Invalid Z Studio OAuth callback URL.");
  const endpoint = new URL("auth/v1/authorize", url);
  endpoint.searchParams.set("provider", provider);
  endpoint.searchParams.set("redirect_to", redirect.toString());
  endpoint.searchParams.set("code_challenge", codeChallenge);
  endpoint.searchParams.set("code_challenge_method", "s256");
  return endpoint.toString();
}
export type SupabaseAuthResult = {
  session: SupabaseAuthSession | null;
  user: SupabaseAuthUser | null;
  needsEmailConfirmation: boolean;
};
const MAX_RESPONSE_BYTES = 256 * 1024;
function isRecord(value: unknown): value is Record<string, unknown> {
  return !!value && typeof value === "object" && !Array.isArray(value);
}
function jwtRole(token: string): string | null {
  const parts = token.split(".");
  if (parts.length !== 3 || !parts[1]) return null;
  try {
    const value = JSON.parse(Buffer.from(parts[1], "base64url").toString("utf8"));
    return typeof value?.role === "string" ? value.role : null;
  } catch { return null; }
}
function config(secrets: Record<string, string>) {
  let url: URL;
  try { url = new URL(secrets.SUPABASE_URL ?? ""); } catch { throw new Error("Set a valid SUPABASE_URL in secrets.z."); }
  if (url.protocol !== "https:" || !url.hostname.endsWith(".supabase.co") || url.hostname.endsWith(".") ||
      url.username || url.password || (url.port && url.port !== "443") || url.pathname !== "/" || url.search || url.hash) {
    throw new Error("SUPABASE_URL must be an HTTPS *.supabase.co project origin.");
  }
  const key = secrets.SUPABASE_PUBLISHABLE_KEY || secrets.SUPABASE_ANON_KEY || "";
  if (!key || key.length > 4096 || (!key.startsWith("sb_publishable_") && jwtRole(key) !== "anon")) {
    throw new Error("Set a Supabase publishable key or legacy anon key; privileged keys are prohibited.");
  }
  return { url, key };
}
async function readResponse(response: Response): Promise<Record<string, unknown>> {
  if (!response.body) return {};
  const reader = response.body.getReader();
  const chunks: Uint8Array[] = [];
  let total = 0;
  try {
    while (true) {
      const part = await reader.read();
      if (part.done) break;
      total += part.value.byteLength;
      if (total > MAX_RESPONSE_BYTES) { await reader.cancel(); throw new Error("Supabase Auth response exceeded its size limit."); }
      chunks.push(part.value);
    }
  } finally { reader.releaseLock(); }
  const bytes = new Uint8Array(total);
  let offset = 0;
  for (const chunk of chunks) { bytes.set(chunk, offset); offset += chunk.byteLength; }
  const text = new TextDecoder("utf-8", { fatal: true }).decode(bytes);
  try { const value: unknown = JSON.parse(text); if (!isRecord(value)) throw new Error(); return value; }
  catch { throw new Error("Supabase Auth returned an invalid response."); }
}
function userSummary(value: unknown): SupabaseAuthUser | null {
  if (!isRecord(value) || typeof value.id !== "string" || value.id.length > 128) return null;
  return { id: value.id, email: typeof value.email === "string" ? value.email.slice(0, 320) : null };
}
function sessionFrom(value: Record<string, unknown>): SupabaseAuthSession | null {
  if (typeof value.access_token !== "string" || typeof value.refresh_token !== "string" ||
      value.access_token.length > 8192 || value.refresh_token.length > 8192) return null;
  const expiresIn = typeof value.expires_in === "number" && Number.isFinite(value.expires_in) ? value.expires_in : 3600;
  const expiresAt = typeof value.expires_at === "number" && Number.isFinite(value.expires_at)
    ? value.expires_at : Math.floor(Date.now() / 1000) + Math.max(0, expiresIn);
  return { access_token: value.access_token, refresh_token: value.refresh_token, expires_at: expiresAt };
}
function credentials(value: unknown): { email: string; password: string } {
  if (!isRecord(value) || typeof value.email !== "string" || typeof value.password !== "string" ||
      value.email.length < 3 || value.email.length > 320 || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(value.email) ||
      value.password.length < 1 || Buffer.byteLength(value.password, "utf8") > 1024) {
    throw new Error("Enter a valid email address and a password no larger than 1 KiB.");
  }
  return { email: value.email.trim(), password: value.password };
}
/** Calls only Supabase's public Auth endpoints. Never logs credentials or token responses. */
export async function executeSupabaseAuth(
  secrets: Record<string, string>,
  operation: SupabaseAuthOperation,
  input?: unknown,
  currentSession?: SupabaseAuthSession | null,
  fetcher: typeof fetch = fetch
): Promise<SupabaseAuthResult> {
  const { url, key } = config(secrets);
  let endpoint: URL;
  let body: Record<string, string> | undefined;
  const headers: Record<string, string> = { apikey: key, Accept: "application/json" };
  if (operation === "signIn") {
    body = credentials(input);
    endpoint = new URL("auth/v1/token?grant_type=password", url);
  } else if (operation === "signUp") {
    body = credentials(input);
    const options = isRecord(input) ? input : {};
    const challenge = typeof options.codeChallenge === "string" ? options.codeChallenge : "";
    const redirectTo = typeof options.redirectTo === "string" ? options.redirectTo : "";
    if (!/^[A-Za-z0-9_-]{43}$/.test(challenge)) throw new Error("A valid PKCE challenge is required for email signup.");
    const redirect = new URL(redirectTo);
    if (redirect.protocol !== "zstudio:" || redirect.hostname !== "auth" || redirect.pathname !== "/callback" || redirect.username || redirect.password || redirect.port || redirect.hash) throw new Error("Invalid email confirmation callback URL.");
    endpoint = new URL("auth/v1/signup", url);
    endpoint.searchParams.set("code_challenge", challenge);
    endpoint.searchParams.set("code_challenge_method", "s256");
    endpoint.searchParams.set("redirect_to", redirect.toString());
  } else if (operation === "exchangeCode") {
    if (!isRecord(input) || typeof input.code !== "string" || input.code.length < 8 || input.code.length > 2048 || typeof input.verifier !== "string" || !/^[A-Za-z0-9_-]{43,128}$/.test(input.verifier)) throw new Error("Invalid or missing PKCE callback code/verifier.");
    endpoint = new URL("auth/v1/token?grant_type=pkce", url);
    body = { auth_code: input.code, code_verifier: input.verifier };
  } else if (operation === "refresh") {
    if (!currentSession?.refresh_token || currentSession.refresh_token.length > 8192) throw new Error("No valid saved Supabase refresh token is available.");
    endpoint = new URL("auth/v1/token?grant_type=refresh_token", url);
    body = { refresh_token: currentSession.refresh_token };
  } else {
    if (!currentSession?.access_token) return { session: null, user: null, needsEmailConfirmation: false };
    endpoint = new URL("auth/v1/logout?scope=local", url);
    headers.Authorization = "Bearer " + currentSession.access_token;
  }
  const response = await fetcher(endpoint, {
    method: "POST", headers: { ...headers, ...(body ? { "Content-Type": "application/json" } : {}) },
    ...(body ? { body: JSON.stringify(body) } : {}), redirect: "error",
    signal: AbortSignal.timeout(15_000)
  });
  if (!response.ok) {
    let message = "Supabase Auth request failed (HTTP " + response.status + ").";
    try {
      const error = await readResponse(response);
      const candidate = typeof error.msg === "string" ? error.msg : typeof error.message === "string" ? error.message : null;
      if (candidate && candidate.length <= 240) message = candidate;
    } catch { /* keep the safe HTTP status message */ }
    throw new Error(message);
  }
  if (operation === "signOut") return { session: null, user: null, needsEmailConfirmation: false };
  const data = await readResponse(response);
  const session = sessionFrom(data);
  const user = userSummary(data.user);
  if ((operation === "signIn" || operation === "refresh" || operation === "exchangeCode") && (!session || !user)) {
    throw new Error("Supabase Auth succeeded without returning a complete session.");
  }
  return { session, user, needsEmailConfirmation: operation === "signUp" && !session };
}
