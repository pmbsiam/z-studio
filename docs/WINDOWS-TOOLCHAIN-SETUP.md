# Windows development toolchains

Z Studio's Windows installer must not silently download every platform SDK. The dependency manager should resolve toolchains by selected build target, show disk/network requirements, verify versions, and reuse a local cache.

## Bootstrap on a Windows development machine

Run PowerShell as Administrator from the repository root:

```powershell
Set-ExecutionPolicy -Scope Process Bypass
.\scripts\setup-windows-toolchains.ps1 -All
```

The script installs:
- Eclipse Temurin JDK 17 (required by Android Gradle builds).
- Git for Windows (source control and terminal support).
- Android Studio when Android toolchains are requested; finish SDK setup in SDK Manager.
- WSL2 enablement when Linux terminal support is requested; restart Windows, then install Kali with `wsl --install -d kali-linux`.

For Android builds, install Android SDK Platform 35, Build Tools 35.0.0 and Platform Tools in Android Studio SDK Manager, and accept the SDK licenses. The Android project uses Gradle Wrapper; Gradle 8.9 is downloaded by the wrapper and should not be installed globally.

## Target-specific dependencies

| Build target | Required environment |
|---|---|
| Android | JDK 17, Android SDK Platform 35, Build Tools 35.0.0, Platform Tools, Gradle Wrapper 8.9 |
| Windows | Windows 10/11, Node.js 22 for IDE development, Windows packaging toolchain |
| Linux | Linux runner/host, Node.js 22, system packaging libraries |
| macOS | macOS host/runner, Xcode command-line tools |
| iOS | macOS host/runner, Xcode + iOS SDK, Apple signing assets for device-distributable IPA |
| Web | Node.js 22; deployment credentials are connected per hosting plugin |

## Important limitations

- This script prepares the Windows development host; it cannot install software on another user's PC remotely.
- WSL2 and Kali require Windows feature enablement, virtualization support and a restart. Kali is not a substitute for a compatible rooted NetHunter kernel.
- Android Studio's first-run SDK download and license acceptance are interactive.
- Windows cannot locally produce a signed macOS app or iOS IPA. Those targets need a macOS/Xcode build host; remote build support is a separate Build Center capability.
- The CI workflows install JDK/Android SDK/Gradle on disposable GitHub runners. That does not mean those SDKs are bundled in the end-user IDE installer.
- Do not download all SDKs on first launch. Install only dependencies for selected targets, report unavailable host toolchains, and offer remote build where configured.
