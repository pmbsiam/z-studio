# Android IDE: Termux and Kali NetHunter Rootless integration

Z Studio's built-in terminal runs in the Android app sandbox. It is intentionally not presented as Kali or as a device-wide shell.

## Supported integration

The IDE can hand commands to the separately installed Termux app through Termux's documented `RUN_COMMAND` service. The user must install Termux from a trusted source, enable `allow-external-apps`, and grant the Termux RUN_COMMAND permission. Android may still restrict background starts; if a handoff is rejected, open Termux directly.

The IDE's **Install Kali Rootless** action invokes the official NetHunter Rootless installer from inside Termux. It does not root the device and does not install a kernel, HID gadget features, Wi-Fi injection, or privileged NetHunter capabilities.

## Install and verify

1. Install Termux and the NetHunter app from the official Kali NetHunter distribution channel. Do not mix Termux APKs from unrelated sources.
2. Open Termux once, update packages, and enable external command execution in Termux settings:
   `allow-external-apps=true`.
3. Grant the Android permission requested by Termux for external RUN_COMMAND calls.
4. In Z Studio, open Terminal and choose **Install Kali Rootless**. Keep Termux in the foreground to complete the interactive installer.
5. After installation, open **Termux / Kali** and verify:
   `command -v nethunter && nethunter -r -- uname -a`
6. Start the Kali shell with `nethunter`; use `exit` to return to Termux.

## Security boundaries

- Rootless Kali is a PRoot userspace, not a rooted host or a Linux kernel replacement.
- Z Studio never requests root, stores Termux credentials, or silently executes arbitrary project code in Kali.
- The project shell remains confined to the IDE's own project directory.
- Commands sent to Termux are user-initiated. Termux's own confirmation and Android permission controls remain authoritative.
- The NetHunter installer is downloaded from the official Kali short URL; inspect the official documentation before running it.

Official documentation: https://www.kali.org/docs/nethunter/nethunter-rootless/


## Device root and kernel diagnostics

The IDE's SDK tools include **Check device root & NetHunter kernel support**. This opens Termux and reports:
- Android device model and active kernel release (`uname -a`).
- Whether a `su` binary exists and whether it can obtain an authorized root identity.
- Whether the NetHunter command/rootfs is installed and whether its root shell can access kernel information.

Interpretation:
- **Rootless available** means the Kali userspace runs under PRoot. It does not grant host root.
- **Root available** is only a prerequisite; it does not prove the device has a compatible NetHunter kernel.
- HID, Wi-Fi injection, USB gadget and other kernel-dependent features remain unavailable unless the exact device/kernel supports them.

Z Studio does not unlock bootloaders, root devices, flash kernels, or attempt privilege escalation. Device-specific kernel installation must be performed manually using the official NetHunter device documentation and only when the exact model is supported.
