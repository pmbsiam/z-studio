import type { ZCapabilityBroker, ZCapabilityName } from "./capability-broker";

export type ZPlatformKind = "web" | "windows" | "macos" | "linux" | "android";
export type ZPlatformAdapter = {
  readonly platform: ZPlatformKind;
  start(projectId: string, broker: ZCapabilityBroker): Promise<void>;
  stop(projectId: string): Promise<void>;
  navigate(projectId: string, page: string): Promise<void>;
  hasNativeCapability(capability: ZCapabilityName): boolean;
};

/** Explicit platform registry: unsupported native capabilities are never silently emulated. */
export class ZPlatformRegistry {
  private adapters = new Map<ZPlatformKind, ZPlatformAdapter>();

  register(adapter: ZPlatformAdapter): void {
    if (!adapter || !["web", "windows", "macos", "linux", "android"].includes(adapter.platform) ||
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

/** Project session coordinates adapter lifecycle with permission and task revocation. */
export class ZPlatformSession {
  private running = false;

  constructor(
    private adapter: ZPlatformAdapter,
    private projectId: string,
    private broker: ZCapabilityBroker
  ) {}

  async start(): Promise<void> {
    if (this.running) throw new Error("Session already running.");
    try {
      await this.adapter.start(this.projectId, this.broker);
      this.running = true;
    } catch (startError) {
      try {
        await this.broker.revokeProject(this.projectId);
      } catch (cleanupError) {
        throw new AggregateError([startError, cleanupError], "Platform start failed and capability cleanup was incomplete.");
      }
      throw startError;
    }
  }

  async navigate(page: string): Promise<void> {
    if (!this.running) throw new Error("Session is not running.");
    if (!/^[A-Za-z][A-Za-z0-9]*$/.test(page) || page.toLowerCase() === "secrets") {
      throw new Error("Invalid page target.");
    }
    await this.adapter.navigate(this.projectId, page);
  }

  async stop(): Promise<void> {
    if (!this.running) return;
    this.running = false;
    let cleanupError: unknown;
    let stopError: unknown;
    try {
      // Revoke first so active capability calls receive cancellation before platform teardown.
      await this.broker.revokeProject(this.projectId);
    } catch (error) {
      cleanupError = error;
    }
    try {
      await this.adapter.stop(this.projectId);
    } catch (error) {
      stopError = error;
    }
    if (cleanupError && stopError) {
      throw new AggregateError([cleanupError, stopError], "Capability cleanup and platform stop both failed.");
    }
    if (cleanupError) throw cleanupError;
    if (stopError) throw stopError;
  }
}
