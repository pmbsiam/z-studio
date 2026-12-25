export type ZCapabilityName =
  | "database.read" | "database.write" | "network.request"
  | "media.camera" | "media.microphone" | "media.location"
  | "storage.read" | "storage.write" | "notifications.send";

export type ZPermissionState = "unknown" | "requesting" | "granted" | "denied" | "revoked";
export type ZPermissionAdapter = {
  request(input: { projectId: string; capability: ZCapabilityName; reason: string }): Promise<boolean>;
  /** Optional native-resource cleanup; broker revocation is enforced even when absent. */
  revoke?(projectId: string, capability: ZCapabilityName): Promise<void>;
};
export type ZCapabilityHandler<I = unknown, O = unknown> =
  (input: I, signal: AbortSignal) => Promise<O> | O;
export type ZCapabilityRegistration<I> = {
  /** Capability-specific schema check. The broker also enforces safe bounded JSON input. */
  validateInput(input: unknown): input is I;
  maxConcurrent?: number;
  timeoutMs?: number;
};
export type ZCapabilityAuditEvent = {
  projectId: string;
  capability: ZCapabilityName;
  event: "permission-requested" | "permission-granted" | "permission-denied"
    | "invocation-started" | "invocation-completed" | "invocation-failed" | "revoked";
  timestamp: number;
};
export type ZCapabilityBrokerOptions = {
  /** Receives metadata only; inputs, outputs, credentials and permission reasons are never logged. */
  onAudit?: (event: ZCapabilityAuditEvent) => void;
};

const KNOWN: ZCapabilityName[] = [
  "database.read", "database.write", "network.request", "media.camera",
  "media.microphone", "media.location", "storage.read", "storage.write",
  "notifications.send"
];
const validId = (value: string): boolean => typeof value === "string" && /^[A-Za-z0-9_-]{1,128}$/.test(value);
const MAX_INPUT_BYTES = 64 * 1024;
const MAX_INPUT_NODES = 4096;
const MAX_INPUT_DEPTH = 16;
const DEFAULT_TIMEOUT_MS = 30_000;
const MAX_TIMEOUT_MS = 120_000;
const DEFAULT_CONCURRENCY = 4;
const MAX_CONCURRENCY = 32;
const FORBIDDEN_KEYS = new Set(["__proto__", "prototype", "constructor"]);

function cloneSafeJson(value: unknown): unknown {
  const seen = new WeakSet<object>();
  let nodes = 0;
  const clone = (input: unknown, depth: number): unknown => {
    if (++nodes > MAX_INPUT_NODES || depth > MAX_INPUT_DEPTH) throw new TypeError("Capability input exceeds structural limits.");
    if (input === null || typeof input === "string" || typeof input === "boolean") return input;
    if (typeof input === "number" && Number.isFinite(input)) return input;
    if (typeof input !== "object") throw new TypeError("Capability input must be bounded JSON data.");
    if (seen.has(input)) throw new TypeError("Capability input cannot contain cycles or shared object references.");
    seen.add(input);
    if (Array.isArray(input)) {
      if (Object.getPrototypeOf(input) !== Array.prototype) throw new TypeError("Capability arrays must be plain arrays.");
      const output: unknown[] = [];
      for (let index = 0; index < input.length; index++) {
        const descriptor = Object.getOwnPropertyDescriptor(input, String(index));
        if (!descriptor || !("value" in descriptor) || !descriptor.enumerable) throw new TypeError("Capability arrays cannot contain holes or accessors.");
        output.push(clone(descriptor.value, depth + 1));
      }
      if (Reflect.ownKeys(input).some(key => key !== "length" && (typeof key !== "string" || !/^(0|[1-9][0-9]*)$/.test(key)))) {
        throw new TypeError("Capability arrays cannot contain custom properties.");
      }
      return Object.freeze(output);
    }
    const prototype = Object.getPrototypeOf(input);
    if (prototype !== Object.prototype && prototype !== null) throw new TypeError("Capability objects must be plain records.");
    const output: Record<string, unknown> = Object.create(null);
    for (const key of Reflect.ownKeys(input)) {
      if (typeof key !== "string" || FORBIDDEN_KEYS.has(key)) throw new TypeError("Capability object contains an unsafe key.");
      const descriptor = Object.getOwnPropertyDescriptor(input, key);
      if (!descriptor || !("value" in descriptor) || !descriptor.enumerable) throw new TypeError("Capability objects cannot contain accessors or hidden properties.");
      output[key] = clone(descriptor.value, depth + 1);
    }
    return Object.freeze(output);
  };
  const safe = clone(value, 0);
  const encoded = JSON.stringify(safe);
  if (encoded === undefined || new TextEncoder().encode(encoded).byteLength > MAX_INPUT_BYTES) {
    throw new TypeError("Capability input exceeds the 64 KiB size limit.");
  }
  return safe;
}

/**
 * Host-owned, deny-by-default capability broker.
 * Grants are volatile and scoped to one project + capability. Each invocation
 * rechecks permission, validates bounded data, enforces quotas and is cancellable.
 */
export class ZCapabilityBroker {
  private handlers = new Map<ZCapabilityName, {
    handler: ZCapabilityHandler;
    validateInput: (input: unknown) => boolean;
    maxConcurrent: number;
    timeoutMs: number;
  }>();
  private states = new Map<string, ZPermissionState>();
  private active = new Map<AbortController, string>();
  private activeCounts = new Map<string, number>();
  private generations = new Map<string, number>();

  constructor(private adapter: ZPermissionAdapter, private options: ZCapabilityBrokerOptions = {}) {
    if (!adapter || typeof adapter.request !== "function") throw new TypeError("Trusted permission adapter required.");
  }

  private key(projectId: string, capability: ZCapabilityName): string {
    if (!validId(projectId) || !KNOWN.includes(capability)) throw new TypeError("Invalid project or capability.");
    return projectId + ":" + capability;
  }

  private audit(projectId: string, capability: ZCapabilityName, event: ZCapabilityAuditEvent["event"]): void {
    try { this.options.onAudit?.({ projectId, capability, event, timestamp: Date.now() }); } catch { /* audit observers cannot alter authorization */ }
  }

  state(projectId: string, capability: ZCapabilityName): ZPermissionState {
    return this.states.get(this.key(projectId, capability)) ?? "unknown";
  }

  register<I, O>(
    capability: ZCapabilityName,
    handler: ZCapabilityHandler<I, O>,
    registration: ZCapabilityRegistration<I>
  ): void {
    if (!KNOWN.includes(capability) || typeof handler !== "function" ||
        !registration || typeof registration.validateInput !== "function" || this.handlers.has(capability)) {
      throw new Error("Invalid or duplicate capability registration; an input validator is required.");
    }
    const maxConcurrent = registration.maxConcurrent ?? DEFAULT_CONCURRENCY;
    const timeoutMs = registration.timeoutMs ?? DEFAULT_TIMEOUT_MS;
    if (!Number.isInteger(maxConcurrent) || maxConcurrent < 1 || maxConcurrent > MAX_CONCURRENCY) {
      throw new TypeError("Capability concurrency must be between 1 and 32.");
    }
    if (!Number.isInteger(timeoutMs) || timeoutMs < 1 || timeoutMs > MAX_TIMEOUT_MS) {
      throw new TypeError("Capability timeout must be between 1 and 120000 milliseconds.");
    }
    this.handlers.set(capability, {
      handler: handler as ZCapabilityHandler,
      validateInput: registration.validateInput,
      maxConcurrent,
      timeoutMs
    });
  }

  async request(projectId: string, capability: ZCapabilityName, reason: string): Promise<ZPermissionState> {
    const key = this.key(projectId, capability);
    if (!this.handlers.has(capability)) throw new Error("Capability is not registered by the trusted host.");
    if (typeof reason !== "string" || reason.trim().length < 3 || reason.length > 300) {
      throw new TypeError("Permission reason must be 3–300 characters.");
    }
    if (this.states.get(key) === "granted") return "granted";

    const generation = (this.generations.get(key) ?? 0) + 1;
    this.generations.set(key, generation);
    this.states.set(key, "requesting");
    this.audit(projectId, capability, "permission-requested");
    try {
      const allowed = await this.adapter.request({ projectId, capability, reason: reason.trim() });
      if (this.generations.get(key) !== generation) return this.state(projectId, capability);
      const next: ZPermissionState = allowed === true ? "granted" : "denied";
      this.states.set(key, next);
      this.audit(projectId, capability, next === "granted" ? "permission-granted" : "permission-denied");
      return next;
    } catch {
      if (this.generations.get(key) === generation) {
        this.states.set(key, "denied");
        this.audit(projectId, capability, "permission-denied");
      }
      return this.state(projectId, capability);
    }
  }

  async invoke<I, O>(
    projectId: string,
    capability: ZCapabilityName,
    input: I,
    signal?: AbortSignal
  ): Promise<O> {
    const key = this.key(projectId, capability);
    const registration = this.handlers.get(capability);
    if (!registration) throw new Error("Capability handler unavailable.");
    if (this.states.get(key) !== "granted") throw new Error("Permission has not been granted.");
    if (signal?.aborted) throw new Error("Invocation cancelled.");

    let safeInput: unknown;
    try {
      safeInput = cloneSafeJson(input);
      if (!registration.validateInput(safeInput)) throw new TypeError("Capability input does not match its registered schema.");
    } catch {
      this.audit(projectId, capability, "invocation-failed");
      throw new TypeError("Capability input is invalid or exceeds its safety limits.");
    }

    const activeCount = this.activeCounts.get(key) ?? 0;
    if (activeCount >= registration.maxConcurrent) throw new Error("Capability concurrency limit reached.");

    const controller = new AbortController();
    const externalAbort = () => controller.abort("external");
    signal?.addEventListener("abort", externalAbort, { once: true });
    this.active.set(controller, key);
    this.activeCounts.set(key, activeCount + 1);
    this.audit(projectId, capability, "invocation-started");

    let timer: ReturnType<typeof setTimeout> | undefined;
    const abortPromise = new Promise<never>((_, reject) => {
      controller.signal.addEventListener("abort", () => {
        reject(new Error(controller.signal.reason === "timeout" ? "Capability invocation timed out." : "Capability invocation cancelled."));
      }, { once: true });
    });
    try {
      const timeout = new Promise<never>((_, reject) => {
        timer = setTimeout(() => {
          controller.abort("timeout");
          reject(new Error("Capability invocation timed out."));
        }, registration.timeoutMs);
      });
      const result = await Promise.race([
        Promise.resolve().then(() => registration.handler(safeInput, controller.signal)),
        abortPromise,
        timeout
      ]);
      if (controller.signal.aborted || this.states.get(key) !== "granted") {
        throw new Error("Capability invocation cancelled or permission revoked.");
      }
      this.audit(projectId, capability, "invocation-completed");
      return result as O;
    } catch (error) {
      this.audit(projectId, capability, "invocation-failed");
      throw error instanceof Error ? error : new Error("Capability invocation failed.");
    } finally {
      if (timer !== undefined) clearTimeout(timer);
      signal?.removeEventListener("abort", externalAbort);
      this.active.delete(controller);
      const remaining = Math.max(0, (this.activeCounts.get(key) ?? 1) - 1);
      if (remaining === 0) this.activeCounts.delete(key);
      else this.activeCounts.set(key, remaining);
    }
  }

  async revoke(projectId: string, capability: ZCapabilityName): Promise<void> {
    const key = this.key(projectId, capability);
    this.generations.set(key, (this.generations.get(key) ?? 0) + 1);
    for (const [controller, scope] of this.active) if (scope === key) controller.abort("revoked");
    this.states.set(key, "revoked");
    this.audit(projectId, capability, "revoked");
    await this.adapter.revoke?.(projectId, capability);
  }

  async revokeProject(projectId: string): Promise<void> {
    if (!validId(projectId)) throw new TypeError("Invalid project ID.");
    const cleanup: Promise<void>[] = [];
    for (const capability of KNOWN) {
      const key = this.key(projectId, capability);
      const previous = this.states.get(key) ?? "unknown";
      this.generations.set(key, (this.generations.get(key) ?? 0) + 1);
      for (const [controller, scope] of this.active) if (scope === key) controller.abort("revoked");
      if (previous !== "unknown" && previous !== "revoked") {
        this.states.set(key, "revoked");
        this.audit(projectId, capability, "revoked");
        if (this.adapter.revoke) cleanup.push(this.adapter.revoke(projectId, capability));
      }
    }
    const outcomes = await Promise.allSettled(cleanup);
    if (outcomes.some(outcome => outcome.status === "rejected")) {
      throw new Error("One or more native capability cleanup operations failed; broker authorization remains revoked.");
    }
  }
}
