# Bundled Toolchains and Installer Size Policy

Status: engineering requirement; not a claim that every toolchain is bundled today.

## User-facing requirement
A released Z Studio installer should be self-contained for the build targets it can build locally on that host. Users should not have to install Node.js, JDK, Gradle, Android SDK components, compiler runtimes, or project templates separately when those components are included in that platform's verified toolchain bundle.

## Hard platform constraints
Some platform toolchains cannot be bundled into every host installer or fit into a 1–1.5 GB installer:
- Xcode and the iOS SDK are macOS-only, large, and subject to Apple's licensing. Windows/Linux/Android installers cannot contain a usable local Xcode toolchain. iOS device IPA builds must use a Mac/Xcode build host and owner-provided signing credentials.
- macOS app packaging/signing requires macOS tooling. A Windows installer cannot make a local macOS build possible.
- Linux packages need Linux host/runtime compatibility and distribution-specific packaging tools.
- Android SDK platforms, build-tools, emulator images and system images can consume multiple gigabytes. Do not bundle emulator system images by default.
- Toolchain redistribution must comply with each vendor's license and redistribution terms.

## Packaging model
1. Bundle the Z compiler, runtime, language services, templates, Gradle Wrapper, required JDK runtime where redistribution is permitted, and all application-owned adapters in the installer.
2. Bundle a verified, minimal Android command-line toolchain only if the measured compressed and installed sizes remain within the approved size budget and licenses permit redistribution. Do not bundle emulator images.
3. Bundle host-native packaging dependencies only for the matching OS. Never put unusable macOS/Xcode files in Windows/Linux/Android installers.
4. Use a signed, versioned, hash-verified Toolchain Pack for optional large components. The Build Center downloads it only when the user selects that target. Cache it for reuse. This is a one-time managed download, not a manual installation workflow.
5. For macOS/iOS builds initiated from non-Mac hosts, provide a configured remote Mac build worker. Explain that the build runs remotely; never claim it is a local build.
6. Web builds should work from the bundled Node/runtime or the embedded compiler runtime; hosting credentials are connected separately through the selected deployment provider.

## Size budget
- Target installer download size: 1.0–1.5 GB maximum per host platform, including bundled components.
- Target installed size: display separately; do not mislabel installer size as installed size.
- CI must measure installer bytes and installed footprint for every architecture and publish both values.
- Fail release validation if a package exceeds 1.5 GB unless the owner explicitly approves a documented exception.
- Prefer compressed toolchain packs, deduplicated shared runtimes, cache reuse and no emulator images.
- Never omit a required component merely to pass the size check. If a target cannot fit or legally be redistributed, mark it as managed remote/one-time toolchain provisioning and show this clearly before build.

## Required Build Center behavior
- Show a per-target readiness state: Bundled, Cached, Needs one-time download, Remote Mac required, or Unsupported.
- A normal user should not need to open a terminal or manually install SDKs.
- Verify toolchain versions and SHA-256 hashes before use; verify downloaded archive signatures where available.
- Keep SDK licenses and user signing credentials explicit. Do not embed private signing keys, API secrets, or Apple certificates in public installers.
- Build only selected targets, preserve successful outputs if another target fails, and report the exact reason for every blocked target.

## Release acceptance
No platform is considered self-contained until CI proves:
- the installer includes the declared bundled components;
- each included toolchain starts and reports the expected version;
- a sample project builds to a real artifact using only bundled/cached/managed remote dependencies;
- installer and installed sizes are measured;
- redistribution/licensing checks pass;
- no manual terminal installation is needed for the advertised local-build targets.
