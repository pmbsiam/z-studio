# Toolchain Bundling and Platform Coverage Policy

Status: engineering requirement; not a claim that every toolchain is bundled today.

## User-facing requirement
Z Studio targets six application outputs: Web, Android, iOS, Windows, macOS and Linux. V2 installer target: keep each base desktop installer below 1 GB. Bundle the Z compiler, IDE, runtime, language services and host-native essentials; provision large SDKs and optional toolchains as version-pinned, hash-verified downloads or through a configured remote build host. Do not include every platform SDK or emulator image in the base installer. Users should not need to manually install dependencies from a terminal for supported one-click workflows.

## Hard platform constraints
- Xcode and the iOS SDK are macOS-only and governed by Apple's licensing. iOS device builds require a Mac/Xcode host and owner-provided signing credentials. Non-Mac hosts must use a configured remote Mac.
- macOS packaging/signing requires macOS tooling and must run on macOS.
- Linux packages must be built and tested on Linux-compatible hosts.
- Android builds require a supported JDK, Gradle, Android SDK platform/build-tools and platform-tools. Emulator images are optional, separately provisioned components because they are large and device-image-specific.
- Signing identities, private keys, Apple certificates, provisioning profiles and deployment tokens remain user-owned secrets. Never embed them in public installers or generated app binaries.
- Every redistributed component must comply with its license and vendor redistribution terms.

## V2 installer-size budget\n- Hard target: each base installer must remain below 1,000,000,000 bytes. CI records compressed installer sizes and fails if the limit is exceeded.\n- SDK packs, emulator images, platform-specific signing assets and optional compilers are downloaded on demand and cached separately.\n- The base package must retain the Z compiler, IDE, local preview, core runtime, API bridge, terminal integration and build orchestration.\n\n## Six-target dependency inventory
The machine-readable inventory is `resources/toolchains/manifest.json`. It declares the expected artifact formats, supported build hosts, required components, optional components, signing inputs and platform restrictions. A component marked `bundled` is only genuinely bundled when its path, SHA-256 and license metadata are present and verified. The manifest is an inventory, not proof of delivery.

## Packaging and provisioning model
1. Bundle the Z compiler, semantic services, runtime, language services, templates, platform adapters and app-owned dependencies in every compatible installer.
2. Bundle host-compatible JDK/Gradle/Android SDK components where licenses permit; otherwise provide a one-click, hash-verified, version-pinned toolchain download and cache it.
3. Bundle Windows/Linux/macOS packaging tools only in the matching host installer.
4. Provision Xcode/iOS SDK on a Mac build worker. Support a remote Mac worker for iOS/macOS builds started from non-Mac devices.
5. Provide optional Android emulator images and device profiles through the managed SDK manager, not as mandatory base components.
6. Keep Web build/export independent of user-installed Node.js where possible by using the packaged compiler/runtime. Deployment providers are connected separately using OAuth/API credentials stored securely.
7. Build Center must show whether each dependency is Bundled, Cached, Installing, Remote-hosted, Blocked by licensing/signing, or Unsupported. It must never silently skip a required dependency.

## Required Build Center behavior
- Discover host OS, architecture, disk space, installed toolchains and versions.
- Install/update/remove managed toolchain packs with progress, cancellation, retry and rollback.
- Verify HTTPS downloads, SHA-256 hashes and signatures where available before extraction.
- Prevent archive path traversal, symlink escape and privilege escalation during installation.
- Cache toolchains by version and architecture; avoid duplicate downloads.
- Show license acceptance before installing components that require it.
- Keep signing credentials in OS-backed secure storage; never include them in logs.
- Build only selected targets, preserve successful outputs if another target fails, and report exact blockers.
- Do not require terminal use for normal setup/build workflows.

## Release acceptance
No target is GREEN until CI and/or a configured target host proves:
- all required dependencies are bundled or automatically provisionable;
- installed versions and hashes match the manifest;
- licensing checks pass;
- a representative Z project compiles into the exact target artifact;
- the artifact is inspected with platform-native tools;
- the artifact installs and launches on a matching emulator/device/OS;
- supported runtime behavior and permissions pass conformance tests;
- Build Center reports accurate results and never reports fake success.

A CI workflow that compiles source or uploads a source ZIP is not proof of an installable application. Simulator-only iOS output is not a device IPA. An unsigned package must be labelled as unsigned.
