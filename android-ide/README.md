# Z Studio for Android (native IDE)

This Android application is the Z Studio IDE itself, separate from the Z-to-Android sample app generator.

## Stack
- Kotlin
- Jetpack Compose and Material 3
- No WebView
- Android app-private local project storage

## Included in this first mobile IDE build
- Z Studio branded native IDE shell
- Z source editor with a line-number gutter
- Multiple local source files in the default project
- Create and delete project files
- Import a Z source file using Android's document picker
- Export the currently edited Z source file
- Automatic local project persistence
- Native Kotlin Z compiler front-end for the currently documented mobile syntax subset, including tag parsing, dot-depth nesting, properties, IDs, secret-literal checks and project-level page references
- Project-wide semantic checks for width/height/position, file calls, ID references and missing pages
- Typed behavior lowering for work/task/action/activity/act-changer declarations
- Bounded behavior runtime for state updates, waits and navigation; capability calls fail closed without a trusted provider
- Interactive preview buttons that dispatch the compiled click activity bindings
- Debugger screen with compiler diagnostics, state snapshot and runtime execution trace
- Multi-project workspace with create, switch, rename and delete
- Nested folder/file management with create, rename, delete and project ZIP export
- Syntax-colored Z source editor with element/property auto-completion suggestions and automatic indentation
- Live-compiled visual preview that updates as the source changes and dispatches declared click/pointer-touch activities
- Native Kotlin Z parser, page linker, ID/reference and property semantic checks
- Typed behavior lowering and bounded runtime for set-state, wait and page navigation
- Interactive preview activity bindings and runtime trace debugger with runtime-state reset
- Web, Android Kotlin, Windows, Linux and macOS source-bundle exporters in Build Center
- Android Keystore encrypted HTTPS API profiles, public-host checks, same-origin requests and bounded JSON REST capability providers (`apiGet` / `apiRequest`)
- Reserved root `secrets.z` file encrypted at rest with project-bound Android Keystore AES-GCM; it is excluded from source builds and project ZIP exports
- Strict declarative plugin ZIP manifest registry; arbitrary plugin code is never extracted or executed
- SDK Manager with grouped Termux package installation (core developer tools, JDK/Gradle, Android platform tools)
- Integrated Android app-process shell with project-root initial working directory
- Termux RUN_COMMAND hand-off for an interactive NetHunter shell and a guided Rootless installer command
- Official Kali NetHunter Rootless setup guide

## Current limitations
This is a native Android mobile IDE MVP, not yet a feature-identical port of the desktop IDE.

- The Kotlin compiler implements the documented mobile subset with project linking, semantic checks, behavior lowering and bounded runtime execution. It is not yet equivalent to every TypeScript desktop compiler rule.
- The preview compiles and renders the supported visual subset live, and dispatches declared click and pointer-touch activities. Editor support includes syntax colors, suggestions and newline indentation, but it is not yet a full Monaco-class editor. The debugger shows diagnostics, runtime state and an execution trace; breakpoints and instruction-by-instruction stepping are not implemented.
- The mobile SDK Manager installs Termux package groups. It does not install the full Android SDK, emulator or Windows/macOS toolchains.
- Web, Android Kotlin, Windows, Linux and macOS exports from this mobile app are source bundles. Desktop installers and Android APKs are not built locally by this mobile package manager.
- Plugin ZIPs are declarative manifests only; arbitrary plugin code is never executed. Current trusted API providers are bounded HTTPS `apiGet` and JSON `apiRequest` operations (GET/POST/PUT/DELETE) using encrypted Android Keystore tokens.
- The integrated shell runs with Android app-process permissions and starts in the project directory; it is not a filesystem jail or Kali Linux. Kali NetHunter Rootless requires a separate Termux/PRoot root filesystem and is launched through Termux.


## Build
Use JDK 17, Android SDK platform 35/build-tools 35.0.0, and Gradle 8.9:

    gradle --no-daemon :app:assembleDebug

APK output:

    app/build/outputs/apk/debug/app-debug.apk
