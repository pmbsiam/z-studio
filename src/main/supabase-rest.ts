export type SupabaseQueryInput = {
  operation: "select" | "insert" | "update" | "delete";
  table: string;
  columns?: string[];
  filters?: Record<string, string | number | boolean>;
  values?: Record<string, unknown>;
  limit?: number;
};

const IDENTIFIER = /^[A-Za-z_][A-Za-z0-9_]{0,62}$/;
const MAX_BODY_BYTES = 64 * 1024;
const MAX_RESPONSE_BYTES = 256 * 1024;

function isPlainRecord(value: unknown): value is Record<string, unknown> {
  if (!value || typeof value !== "object" || Array.isArray(value)) return false;
  const prototype = Object.getPrototypeOf(value);
  return prototype === Object.prototype || prototype === null;
}

export function validateSupabaseProjectUrl(value: string): URL {
  let url: URL;
  try { url = new URL(value); } catch { throw new Error("SUPABASE_URL must be a valid HTTPS Supabase project URL."); }
  if (url.protocol !== "https:" || !url.hostname.endsWith(".supabase.co") ||
      url.hostname.endsWith(".") || url.username || url.password ||
      (url.port && url.port !== "443") || url.pathname !== "/" ||
      url.search || url.hash) {
    throw new Error("SUPABASE_URL must be an HTTPS *.supabase.co project origin without credentials or extra path.");
  }
  return url;
}

function readJwtRole(token: string): string | null {
  const parts = token.split(".");
  if (parts.length !== 3 || !parts[1]) return null;
  try {
    const payload = JSON.parse(Buffer.from(parts[1], "base64url").toString("utf8"));
    return typeof payload?.role === "string" ? payload.role : null;
  } catch { return null; }
}

function validateApiKey(key: string): void {
  if (key.length > 4096) throw new Error("Supabase API key is too long.");
  if (key.startsWith("sb_publishable_")) return;
  if (readJwtRole(key) !== "anon") throw new Error("Use a Supabase publishable key or legacy anon key, never a service_role or secret key.");
}

function validateUserAccessToken(token: string): void {
  if (token.length > 8192 || readJwtRole(token) !== "authenticated") {
    throw new Error("SUPABASE_ACCESS_TOKEN must be a user access token with the authenticated role; service_role tokens are prohibited.");
  }
}

function validateInput(input: unknown): SupabaseQueryInput {
  if (!isPlainRecord(input)) throw new Error("Supabase query input must be an object.");
  const operation = input.operation;
  const table = input.table;
  if (!["select", "insert", "update", "delete"].includes(String(operation)) ||
      typeof table !== "string" || !IDENTIFIER.test(table)) {
    throw new Error("Invalid Supabase operation or table identifier.");
  }
  const filters = input.filters === undefined ? {} : input.filters;
  if (!isPlainRecord(filters) || Object.keys(filters).length > 20) throw new Error("Supabase filters must be a bounded object.");
  for (const [key, value] of Object.entries(filters)) {
    if (!IDENTIFIER.test(key) || !["string", "number", "boolean"].includes(typeof value) ||
        (typeof value === "number" && !Number.isFinite(value)) ||
        (typeof value === "string" && value.length > 512)) throw new Error("Invalid Supabase filter.");
  }
  if ((operation === "update" || operation === "delete") && Object.keys(filters).length === 0) {
    throw new Error("Supabase update and delete require at least one explicit filter.");
  }
  const columns = input.columns;
  if (columns !== undefined && (!Array.isArray(columns) || columns.length < 1 || columns.length > 32 ||
      columns.some(column => typeof column !== "string" || !IDENTIFIER.test(column)))) {
    throw new Error("Supabase columns must be a list of safe column identifiers.");
  }
  if (operation !== "select" && columns !== undefined) throw new Error("Columns projection is supported only for select.");
  if (operation === "insert" && Object.keys(filters).length > 0) throw new Error("Insert does not accept filters.");
  const values = input.values;
  if ((operation === "insert" || operation === "update") && (!isPlainRecord(values) || Object.keys(values).length === 0)) {
    throw new Error("Supabase insert and update require a non-empty values object.");
  }
  if (values !== undefined && !isPlainRecord(values)) throw new Error("Supabase values must be a JSON object.");
  if ((operation === "select" || operation === "delete") && values !== undefined) throw new Error("This Supabase operation does not accept values.");
  if (values !== undefined && Buffer.byteLength(JSON.stringify(values), "utf8") > MAX_BODY_BYTES) {
    throw new Error("Supabase request body exceeds 64 KiB.");
  }
  const limit = input.limit;
  if (limit !== undefined && (!Number.isInteger(limit) || Number(limit) < 1 || Number(limit) > 100)) {
    throw new Error("Supabase select limit must be between 1 and 100.");
  }
  if (operation !== "select" && limit !== undefined) throw new Error("Limit is supported only for select.");
  return {
    operation: operation as SupabaseQueryInput["operation"],
    table,
    ...(columns ? { columns: columns as string[] } : {}),
    filters: filters as SupabaseQueryInput["filters"],
    ...(values ? { values } : {}),
    ...(limit !== undefined ? { limit: Number(limit) } : {})
  };
}

async function readBounded(response: Response): Promise<string> {
  if (!response.body) return "";
  const reader = response.body.getReader();
  const chunks: Uint8Array[] = [];
  let total = 0;
  try {
    while (true) {
      const { done, value } = await reader.read();
      if (done) break;
      total += value.byteLength;
      if (total > MAX_RESPONSE_BYTES) {
        await reader.cancel();
        throw new Error("Supabase response exceeds the 256 KiB safety limit.");
      }
      chunks.push(value);
    }
  } finally { reader.releaseLock(); }
  const joined = new Uint8Array(total);
  let offset = 0;
  for (const chunk of chunks) { joined.set(chunk, offset); offset += chunk.byteLength; }
  return new TextDecoder("utf-8", { fatal: true }).decode(joined);
}

/** Executes a restricted PostgREST operation using a publishable/anon key and optional user access token. */
export async function executeSupabaseQuery(
  secrets: Record<string, string>,
  rawInput: unknown,
  signal: AbortSignal,
  fetcher: typeof fetch = fetch
): Promise<unknown> {
  const input = validateInput(rawInput);
  const projectUrl = validateSupabaseProjectUrl(secrets.SUPABASE_URL ?? "");
  const apiKey = secrets.SUPABASE_PUBLISHABLE_KEY || secrets.SUPABASE_ANON_KEY || "";
  if (!apiKey) throw new Error("Set SUPABASE_PUBLISHABLE_KEY or SUPABASE_ANON_KEY in secrets.z first.");
  validateApiKey(apiKey);
  const accessToken = secrets.SUPABASE_ACCESS_TOKEN;
  if (accessToken) validateUserAccessToken(accessToken);

  const endpoint = new URL("rest/v1/" + encodeURIComponent(input.table), projectUrl);
  const query = new URLSearchParams();
  if (input.operation === "select") query.set("select", (input.columns ?? ["*"]).join(","));
  for (const [column, value] of Object.entries(input.filters ?? {})) {
    query.set(column, "eq." + (typeof value === "string" ? JSON.stringify(value) : String(value)));
  }
  if (input.limit !== undefined) query.set("limit", String(input.limit));
  endpoint.search = query.toString();

  const method = input.operation === "select" ? "GET" :
    input.operation === "insert" ? "POST" : input.operation === "update" ? "PATCH" : "DELETE";
  const headers: Record<string, string> = { apikey: apiKey, Accept: "application/json" };
  if (accessToken) headers.Authorization = "Bearer " + accessToken;
  else if (!apiKey.startsWith("sb_publishable_")) headers.Authorization = "Bearer " + apiKey;
  if (input.operation === "insert" || input.operation === "update") {
    headers["Content-Type"] = "application/json";
    headers.Prefer = "return=representation";
  }
  const controller = new AbortController();
  const cancel = () => controller.abort();
  signal.addEventListener("abort", cancel, { once: true });
  const timeout = setTimeout(cancel, 15_000);
  try {
    if (signal.aborted) throw new Error("Supabase request cancelled.");
    const response = await fetcher(endpoint, {
      method, headers, ...(input.values ? { body: JSON.stringify(input.values) } : {}),
      redirect: "error", signal: controller.signal
    });
    if (!response.ok) throw new Error("Supabase request failed (HTTP " + response.status + "). Check table permissions, API exposure and row-level security policies.");
    if (response.status === 204) return null;
    const body = await readBounded(response);
    if (!body) return null;
    try { return JSON.parse(body); } catch { throw new Error("Supabase returned a non-JSON response."); }
  } catch (error) {
    if (controller.signal.aborted) throw new Error(signal.aborted ? "Supabase request cancelled." : "Supabase request timed out.");
    if (error instanceof Error && (error.message.startsWith("Supabase ") || error.message.startsWith("Use a Supabase "))) throw error;
    throw new Error("Supabase network request failed.");
  } finally {
    clearTimeout(timeout);
    signal.removeEventListener("abort", cancel);
  }
}
