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
- Complete Android-side Z source front-end for tag parsing, dot-depth nesting, properties, IDs, secret literals and project-level page references
- Project-wide semantic checks for width/height/position, file calls, ID references and missing pages
- Typed behavior lowering for work/task/action/activity/act-changer declarations
- Bounded behavior runtime for state updates, waits and navigation; capability calls fail closed without a trusted provider
- Interactive preview buttons that dispatch the compiled click activity bindings
- Debugger screen with compiler diagnostics, state snapshot and runtime execution trace
- Multi-project workspace with create, switch, rename and delete
- Nested folder/file management with create, rename, delete and project ZIP export
- Syntax-colored Z source editor with starter auto-completion suggestions
- Static visual preview that updates as the source changes
- Native Kotlin Z parser, page linker, ID/reference and property semantic checks
- Typed behavior lowering and bounded runtime for set-state, wait and page navigation
- Interactive preview click bindings and runtime trace debugger
- Web, Android Kotlin, Windows, Linux and macOS source-bundle exporters in Build Center
- Android Keystore encrypted HTTPS API profiles and API health-check
- Plugin ZIP manifest registry with strict validation and no arbitrary plugin code execution
- SDK Manager with grouped Termux package installation (core developer tools, JDK/Gradle, Android platform tools)
- Integrated Android app-process shell with project-root initial working directory
- Termux RUN_COMMAND hand-off for an interactive NetHunter shell and a guided Rootless installer command
- Termux RUN_COMMAND hand-off for an interactive NetHunter shell and a guided Rootless installer command
- Official Kali NetHunter Rootless setup guide

## Current limitations
This first Android IDE release is a mobile editor MVP, not yet a complete port of the desktop IDE.
The Android app now includes its own Kotlin Z parser, semantic/project linker and typed behavior lowerer. It is a native mobile compiler implementation for the documented syntax subset; it is not yet feature-identical with every TypeScript desktop compiler/backend rule.
The preview renderer handles the compiled visual subset and dispatches supported click-bound behaviors. The integrated shell runs Android's restricted app process environment; it is not Kali Linux. Kali rootless requires a separate Termux/PRoot rootfs installation using the official NetHunter Rootless process. This app can open Termux and the official guide, but does not bundle the Kali rootfs or claim to provide a full Kali distribution. Z behavior execution, full project-wide compiler/linker, Supabase/auth, encrypted secrets.z, capability integrations, the full asset pipeline, debugger/runtime stepping, and Android-side native multi-platform packaging are not yet implemented in this mobile app.

## Build
Use JDK 17, Android SDK platform 35/build-tools 35.0.0, and Gradle 8.9:

    gradle --no-daemon :app:assembleDebug

APK output:

    app/build/outputs/apk/debug/app-debug.apk
