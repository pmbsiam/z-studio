import type { ZCapabilityBroker, ZCapabilityName } from "./capability-broker";

export type ZPlatformKind = "web" | "windows" | "macos" | "linux" | "android" | "ios";
export type ZPlatformAdapter = {
  readonly platform: ZPlatformKind;
  start(projectId: string, broker: ZCapabilityBroker): Promise<void>;
  stop(projectId: string): Promise<void>;
  navigate(projectId: string, page: string): Promise<void>;
  hasNativeCapability(capability: ZCapabilityName): boolean;
};
export type ZPlatformSessionState = "idle" | "starting" | "running" | "stopping" | "stopped" | "failed";

const validProjectId = (value: string): boolean => /^[A-Za-z0-9_-]{1,128}$/.test(value);
const validPage = (value: string): boolean => /^[A-Za-z][A-Za-z0-9]*$/.test(value) && value.toLowerCase() !== "secrets";

/** Explicit platform registry: unsupported native capabilities are never silently emulated. */
export class ZPlatformRegistry {
  private adapters = new Map<ZPlatformKind, ZPlatformAdapter>();

  register(adapter: ZPlatformAdapter): void {
    if (!adapter || !["web", "windows", "macos", "linux", "android", "ios"].includes(adapter.platform) ||
        typeof adapter.start !== "function" || typeof adapter.stop !== "function" ||
        typeof adapter.navigate !== "function" || typeof adapter.hasNativeCapability !== "function") {
      throw new TypeError("Invalid platform adapter.");
    }
    if (this.adapters.has(adapter.platform)) throw new Error("Platform adapter already registered.");
    this.adapters.set(adapter.platform, adapter);
  }

  get(platform: ZPlatformKind): ZPlatformAdapter {
    const adapter = this.adapters.get(platform);
    if (!adapter) throw new Error("Platform adapter is not installed.");
    return adapter;
  }

  supports(platform: ZPlatformKind, capability: ZCapabilityName): boolean {
    return this.get(platform).hasNativeCapability(capability);
  }
}

/**
 * Owns one project runtime lifecycle. Navigation and capabilities are restricted
 * to the exact resolved project pages and platform-declared native features.
 */
export class ZPlatformSession {
  private lifecycle: ZPlatformSessionState = "idle";
  private startPromise?: Promise<void>;
  private stopPromise?: Promise<void>;
  private readonly allowedPages: ReadonlySet<string>;

  constructor(
    private adapter: ZPlatformAdapter,
    private projectId: string,
    private broker: ZCapabilityBroker,
    pages: readonly string[]
  ) {
    if (!adapter || !validProjectId(projectId) || !Array.isArray(pages) || pages.length === 0 ||
        pages.some(page => typeof page !== "string" || !validPage(page)) ||
        new Set(pages).size !== pages.length) {
      throw new TypeError("Platform session requires a valid project ID and unique resolved page list.");
    }
    this.allowedPages = new Set(pages);
  }

  get state(): ZPlatformSessionState {
    return this.lifecycle;
  }

  supports(capability: ZCapabilityName): boolean {
    return this.adapter.hasNativeCapability(capability);
  }

  async start(): Promise<void> {
    if (this.lifecycle !== "idle" && this.lifecycle !== "stopped") {
      throw new Error("Platform session cannot start from state " + this.lifecycle + ".");
    }
    this.lifecycle = "starting";
    const operation = (async () => {
      try {
        await this.adapter.start(this.projectId, this.broker);
        this.lifecycle = "running";
      } catch (startError) {
        this.lifecycle = "failed";
        const cleanupErrors: unknown[] = [];
        try { await this.broker.revokeProject(this.projectId); } catch (error) { cleanupErrors.push(error); }
        try { await this.adapter.stop(this.projectId); } catch (error) { cleanupErrors.push(error); }
        if (cleanupErrors.length) {
          throw new AggregateError([startError, ...cleanupErrors], "Platform startup failed and cleanup was incomplete.");
        }
        throw startError;
      }
    })();
    this.startPromise = operation;
    try {
      await operation;
    } finally {
      if (this.startPromise === operation) this.startPromise = undefined;
    }
  }

  async navigate(page: string): Promise<void> {
    if (this.lifecycle !== "running") throw new Error("Platform session is not running.");
    if (typeof page !== "string" || !this.allowedPages.has(page)) {
      throw new Error("Navigation target is not an exact page in the resolved project.");
    }
    await this.adapter.navigate(this.projectId, page);
  }

  async requestCapability(capability: ZCapabilityName, reason: string): Promise<"granted" | "denied" | "revoked" | "unknown" | "requesting"> {
    if (this.lifecycle !== "running") throw new Error("Platform session is not running.");
    if (!this.adapter.hasNativeCapability(capability)) throw new Error("Capability is not supported by this platform.");
    return this.broker.request(this.projectId, capability, reason);
  }

  async invokeCapability<I, O>(capability: ZCapabilityName, input: I, signal?: AbortSignal): Promise<O> {
    if (this.lifecycle !== "running") throw new Error("Platform session is not running.");
    if (!this.adapter.hasNativeCapability(capability)) throw new Error("Capability is not supported by this platform.");
    return this.broker.invoke<I, O>(this.projectId, capability, input, signal);
  }

  async revokeCapability(capability: ZCapabilityName): Promise<void> {
    if (this.lifecycle !== "running") throw new Error("Platform session is not running.");
    await this.broker.revoke(this.projectId, capability);
  }

  async stop(): Promise<void> {
    if (this.lifecycle === "starting" && this.startPromise) {
      try { await this.startPromise; } catch { return; }
    }
    if (this.lifecycle === "idle" || this.lifecycle === "stopped" || this.lifecycle === "failed") return;
    if (this.lifecycle === "stopping" && this.stopPromise) return this.stopPromise;
    if (this.lifecycle !== "running") return;

    this.lifecycle = "stopping";
    const operation = (async () => {
      const errors: unknown[] = [];
      // Revoke first so active capability calls receive cancellation before platform teardown.
      try { await this.broker.revokeProject(this.projectId); } catch (error) { errors.push(error); }
      try { await this.adapter.stop(this.projectId); } catch (error) { errors.push(error); }
      this.lifecycle = errors.length ? "failed" : "stopped";
      if (errors.length === 1) throw errors[0];
      if (errors.length > 1) throw new AggregateError(errors, "Capability cleanup and platform stop failed.");
    })();
    this.stopPromise = operation;
    try {
      await operation;
    } finally {
      if (this.stopPromise === operation) this.stopPromise = undefined;
    }
  }
}
