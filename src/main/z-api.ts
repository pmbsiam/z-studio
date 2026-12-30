import { lookup } from "node:dns/promises";
import { isIP } from "node:net";

export type ZApiResponseFormat = "auto" | "json" | "xml" | "text" | "binary";
export type ZApiRequest = {
  url: string;
  method?: "GET" | "POST" | "PUT" | "PATCH" | "DELETE" | "HEAD";
  headers?: Record<string, string>;
  body?: unknown;
  bodyFormat?: "json" | "text";
  responseFormat?: ZApiResponseFormat;
  timeoutMs?: number;
  secretName?: string;
  secretHeader?: string;
};
export type ZApiResponse = {
  ok: boolean;
  status: number;
  statusText: string;
  contentType: string;
  format: Exclude<ZApiResponseFormat, "auto">;
  data: unknown;
};

const MAX_REQUEST_BYTES = 1024 * 1024;
const MAX_RESPONSE_BYTES = 5 * 1024 * 1024;
const ALLOWED_METHODS = new Set(["GET", "POST", "PUT", "PATCH", "DELETE", "HEAD"]);
const BLOCKED_HEADERS = new Set(["host", "content-length", "cookie", "set-cookie", "connection", "transfer-encoding", "upgrade", "proxy-authorization", "proxy-connection", "authorization", "x-api-key", "api-key"]);

function isPrivateAddress(address: string): boolean {
  const version = isIP(address);
  if (version === 4) {
    const octets = address.split(".").map(Number);
    const [a, b] = octets;
    return a === 0 || a === 10 || a === 127 || a >= 224 ||
      (a === 100 && b >= 64 && b <= 127) ||
      (a === 169 && b === 254) || (a === 172 && b >= 16 && b <= 31) ||
      (a === 192 && b === 168) || (a === 192 && b === 0) ||
      (a === 198 && (b === 18 || b === 19 || b === 51)) ||
      (a === 203 && b === 0);
  }
  if (version === 6) {
    const value = address.toLowerCase();
    return value === "::" || value === "::1" || value.startsWith("fc") ||
      value.startsWith("fd") || value.startsWith("fe8") || value.startsWith("fe9") ||
      value.startsWith("fea") || value.startsWith("feb") || value.startsWith("ff") ||
      value.startsWith("::ffff:") || value.startsWith("2001:db8:");
  }
  return true;
}

export async function validateZApiUrl(raw: string, resolver = lookup): Promise<URL> {
  if (typeof raw !== "string" || raw.length > 2048) throw new Error("API URL must be a string no longer than 2048 characters.");
  let url: URL;
  try { url = new URL(raw); } catch { throw new Error("API URL is invalid."); }
  if (url.protocol !== "https:" || url.username || url.password || url.hash) {
    throw new Error("API requests require an HTTPS URL without embedded credentials or fragments.");
  }
  if (isIP(url.hostname)) throw new Error("IP-literal API destinations are not allowed; use a verified public DNS hostname.");
  const host = url.hostname.toLowerCase();
  if (host === "localhost" || host.endsWith(".localhost") || host.endsWith(".local") || !host.includes(".")) {
    throw new Error("Local and single-label API destinations are blocked.");
  }
  const addresses = await resolver(host, { all: true, verbatim: true });
  if (!addresses.length || addresses.some(item => isPrivateAddress(item.address))) {
    throw new Error("API destination resolves to a private, reserved or unavailable address.");
  }
  return url;
}

async function readBounded(response: Response, maximum = MAX_RESPONSE_BYTES): Promise<Uint8Array> {
  if (!response.body) return new Uint8Array();
  const reader = response.body.getReader();
  const chunks: Uint8Array[] = [];
  let total = 0;
  try {
    while (true) {
      const part = await reader.read();
      if (part.done) break;
      total += part.value.byteLength;
      if (total > maximum) {
        await reader.cancel().catch(() => undefined);
        throw new Error("API response exceeds the 5 MiB safety limit.");
      }
      chunks.push(part.value);
    }
  } finally { reader.releaseLock(); }
  const result = new Uint8Array(total);
  let offset = 0;
  for (const chunk of chunks) { result.set(chunk, offset); offset += chunk.byteLength; }
  return result;
}

function safeHeaders(input: unknown): Headers {
  const result = new Headers();
  if (input === undefined) return result;
  if (!input || typeof input !== "object" || Array.isArray(input)) throw new Error("API headers must be a plain object.");
  for (const [name, value] of Object.entries(input as Record<string, unknown>)) {
    if (!/^[!#$%&'*+.^_`|~0-9A-Za-z-]{1,80}$/.test(name) || BLOCKED_HEADERS.has(name.toLowerCase())) {
      throw new Error("API header name is invalid or reserved.");
    }
    if (typeof value !== "string" || value.length > 8192 || /[\r\n]/.test(value)) throw new Error("API header values must be bounded strings without line breaks.");
    result.set(name, value);
  }
  return result;
}

function resolveFormat(requested: ZApiResponseFormat, contentType: string): Exclude<ZApiResponseFormat, "auto"> {
  if (requested !== "auto") return requested;
  if (/\bjson\b/i.test(contentType)) return "json";
  if (/\bxml\b/i.test(contentType) || /\+xml\b/i.test(contentType)) return "xml";
  if (/^text\//i.test(contentType)) return "text";
  return "binary";
}

export async function executeZApiRequest(
  request: ZApiRequest,
  secrets: Readonly<Record<string, string>> = {},
  fetcher: typeof fetch = fetch,
  resolver: typeof lookup = lookup
): Promise<ZApiResponse> {
  if (!request || typeof request !== "object") throw new Error("API request configuration is required.");
  const method = request.method ?? "GET";
  if (!ALLOWED_METHODS.has(method)) throw new Error("Unsupported API method.");
  const url = await validateZApiUrl(request.url, resolver);
  const headers = safeHeaders(request.headers);
  if (request.secretName !== undefined) {
    if (!/^[A-Z][A-Z0-9_]{0,63}$/.test(request.secretName) || !request.secretHeader) throw new Error("Secret-backed API authentication requires a valid secretName and secretHeader.");
    const secret = secrets[request.secretName];
    if (!secret) throw new Error("The referenced API secret is not configured in secrets.z.");
    if (!/^[A-Za-z0-9-]{1,80}$/.test(request.secretHeader) || ["host","content-length","cookie","set-cookie","connection","transfer-encoding","upgrade"].includes(request.secretHeader.toLowerCase())) throw new Error("The API secret header is reserved or invalid.");
    headers.set(request.secretHeader, secret);
  }
  let body: string | undefined;
  if (request.body !== undefined) {
    if (method === "GET" || method === "HEAD") throw new Error("GET and HEAD API requests cannot contain a body.");
    body = request.bodyFormat === "text" ? String(request.body) : JSON.stringify(request.body);
    if (body === undefined || new TextEncoder().encode(body).byteLength > MAX_REQUEST_BYTES) throw new Error("API request body exceeds the 1 MiB limit.");
    if (request.bodyFormat !== "text" && !headers.has("content-type")) headers.set("content-type", "application/json");
  }
  const timeout = Math.max(1000, Math.min(60_000, Math.trunc(request.timeoutMs ?? 20_000)));
  const response = await fetcher(url, {
    method,
    headers,
    body,
    redirect: "error",
    signal: AbortSignal.timeout(timeout)
  });
  const contentType = (response.headers.get("content-type") ?? "").slice(0, 256);
  const format = resolveFormat(request.responseFormat ?? "auto", contentType);
  const bytes = await readBounded(response);
  let data: unknown;
  if (format === "binary") data = Buffer.from(bytes).toString("base64");
  else {
    const text = new TextDecoder("utf-8", { fatal: false }).decode(bytes);
    if (format === "json") {
      try { data = JSON.parse(text); } catch { throw new Error("API response was not valid JSON."); }
    } else data = text;
  }
  return { ok: response.ok, status: response.status, statusText: response.statusText, contentType, format, data };
}
