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
- Structural syntax diagnostics for tag nesting and final-period punctuation
- Static preview for common text, container, button, input, image, video and audio elements

## Current limitations
This first Android IDE release is a mobile editor MVP, not yet a complete port of the desktop IDE.
The mobile Check command performs structural validation only; it does not invoke the complete TypeScript compiler.
The preview is static. Z behavior execution, project-wide linking, Supabase/auth, encrypted secrets.z, capability integrations, the full asset pipeline, and native app packaging from inside Android are not implemented in this Android app yet.

## Build
Use JDK 17, Android SDK platform 35/build-tools 35.0.0, and Gradle 8.9:

    gradle --no-daemon :app:assembleDebug

APK output:

    app/build/outputs/apk/debug/app-debug.apk
