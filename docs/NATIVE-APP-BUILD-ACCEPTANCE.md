# Z Studio Native App Build Acceptance Specification

Status: implementation target; not a completion claim.
Owner: PMB SIAM
Branch: release/native-app-build-pipeline

## Product outcome

Z Studio is the authoring IDE and the Z compiler/build system. A developer writes a Z project once, previews and validates it in Z Studio, then selects a target and obtains a real, installable/distributable application artifact. A source ZIP is not a successful application build.

The first deliverable is the Z Studio IDE application itself on supported desktop platforms and Android. The second deliverable is the in-IDE Z project build pipeline.

## Required artifact matrix

| Target | Required artifact | Build host/toolchain | Signing requirement |
| --- | --- | --- | --- |
| Windows | .exe installer and portable .exe | Windows runner, Node/Electron toolchain | Authenticode signing for trusted public distribution; unsigned builds must be labelled |
| macOS | .dmg (and optional .zip) | macOS runner, Xcode command line tools | Developer ID signing + notarization for public distribution |
| Android | installable .apk and release .aab | JDK 17, Android SDK/Gradle | Debug APK for testing; release APK/AAB must be signed with a user-controlled upload/release key |
| iOS | native SwiftUI Simulator `.app` bundle (development); signed `.ipa` (device distribution) | macOS runner, Xcode, iOS SDK, XcodeGen | Apple Distribution certificate + provisioning profile for device IPA; signing credentials supplied by the owner |
| Web | ZIP containing HTML/CSS/JS/assets | Any supported desktop host | Not applicable |

An iOS simulator build, source archive, generated Kotlin/Swift source, or successful compilation without the expected artifact is not a passing target build.

## Required IDE workflow

1. Open/create a multi-file .z project and identify index.z as the entry point.
2. Edit with Z syntax highlighting, diagnostics, navigation, completion and formatting.
3. Run semantic analysis and project-wide symbol/file resolution.
4. Preview using the same behavior/runtime contract as exported targets.
5. Bind local media assets and validate paths, sizes and MIME types.
6. Choose Web, Android, Windows, macOS, Linux or iOS.
7. Choose Build (artifact) or Export Source (project archive); never conflate the two.
8. Show toolchain readiness, missing signing inputs, progress, compiler diagnostics and build logs.
9. Verify the output exists, is non-empty, has the expected extension and passes platform-specific inspection before reporting success.
10. Save the artifact to a user-selected destination and show its exact path and build metadata.

## Compiler and runtime acceptance gates

- The Z grammar and semantics must follow the author's approved specification. Do not invent conditional syntax or silently normalize case-sensitive identifiers.
- Lexer/parser errors must have file, line, column and source range.
- Semantic/type analysis must reject invalid expressions, incompatible values, duplicate declarations and unresolved references.
- Project linking must resolve file:#pageName. and element:#elementId according to the approved case-sensitive rules and reject missing/ambiguous references.
- Behavior lowering must preserve the specified work/task/action/activity semantics.
- Capability calls must pass through a typed broker with explicit permission checks and lifecycle handling. Missing platform adapters are hard errors, never fake success or placeholder behavior.
- Runtime behavior and layout must be tested against the same conformance fixtures on every backend.
- All output paths and imported assets must be confined to the project/output roots; reject symlinks/path traversal and enforce resource limits.

## Backend acceptance gates

### Web
- Generate HTML, CSS, JS and copied assets.
- Include page navigation and the supported behavior runtime.
- Produce a valid ZIP with a working entry page.
- Run browser tests against the extracted ZIP, not only in-memory preview.

### Android
- Generate a native Kotlin/Android project; no WebView.
- Implement real native controls, media, navigation, input/data handling and supported capability adapters.
- Any unsupported construct blocks the build with a source-linked diagnostic.
- Build and inspect a real debug APK and debug AAB in CI; add signed release APK/AAB as a separate protected signing flow.
- Test installation and launch on emulator/device.

### Windows
- Generate a sandboxed native desktop app package from the compiled project.
- Produce installer and portable EXE on Windows.
- Test launch, navigation, filesystem boundaries, permissions and packaged resources.

### macOS
- Generate a sandboxed native desktop app package from the compiled project.
- Produce a DMG on macOS.
- Test launch, navigation, permissions, packaged resources and signing/notarization when credentials are configured.

### iOS
- Implement a dedicated native Swift/SwiftUI backend; do not label a web archive or Android project as iOS output.
- Map supported Z layout, controls, media, navigation and activities to native iOS equivalents; missing media bindings and unsupported capabilities must block with diagnostics.
- The in-IDE iOS target exports a native SwiftUI project ZIP on any host and can build an unsigned iOS Simulator `.app` bundle on macOS with Xcode and XcodeGen.
- Device `.ipa` export remains gated on Apple signing credentials and provisioning profiles; do not label a Simulator `.app` as an IPA.

## Z Studio IDE app matrix

- Windows installer/portable EXE.
- macOS DMG.
- Linux AppImage/DEB.
- Android native IDE APK.
- iOS IDE IPA only after the native iOS IDE client exists and Apple signing is configured.

The IDE's own build pipeline must be exercised to build a sample Z application on every supported target. CI builds alone do not prove the in-IDE workflow works.

## Release gates

A target is GREEN only when:
1. Type-check and unit tests pass.
2. Compiler/backend conformance tests pass.
3. The actual package is generated on its native runner.
4. The artifact is inspected (file type, non-zero size, signature status).
5. Install/launch smoke test passes on a runner, emulator or device.
6. The IDE reports accurate diagnostics and never reports success when a step failed.

Do not publish an overall GREEN state while any required target is red, blocked or unverified.

## Implementation order

1. Freeze and version the approved Z language specification and compiler conformance fixtures.
2. Complete compiler semantics, expression validation, project linking and diagnostics.
3. Complete the typed capability broker and shared behavior runtime.
4. Bring web and Android backends to conformance; remove placeholder media/control behavior.
5. Complete desktop build orchestration and artifact inspection.
6. Add the native iOS backend and Xcode/IPA pipeline.
7. Finish IDE UX for project explorer, preview, diagnostics, build profiles, logs and signing setup.
8. Build the Z Studio IDE apps themselves for Windows, macOS, Linux and Android; add iOS only with a native client.
9. Run end-to-end tests where Z Studio itself builds real sample apps for every target.
10. Publish signed release artifacts only when owner-controlled credentials are configured.

## Current known gaps from the main branch review

- Build UI and host-side build orchestration now include Web, Android, Windows, Linux, macOS and an iOS SwiftUI Simulator target.
- Android generator accepts explicit image/video/audio asset bindings, verifies file signatures and size limits, bundles assets, and emits native ImageView/VideoView/MediaPlayer code. Media without a verified binding still blocks generation.
- Desktop generated apps wrap compiled web output in a sandboxed Electron shell. A narrow preload permission bridge now validates the sender, prompts the user, supports revocation and clears volatile grants on window close. Native capability providers remain incomplete; unsupported operations must remain blocked.
- A native SwiftUI iOS backend, in-IDE source export, macOS Simulator build path and Xcode CI workflow exist. The IDE build path requires XcodeGen and Xcode on macOS; signed IPA export additionally requires owner-provided Apple signing secrets.
- The current PR CI has independently verified Windows, Linux/macOS, generated Android APK and native Android IDE APK artifacts. These are debug/test packages, not proof of signed store-ready releases.
- Current package verification checks artifact format and upload; end-to-end install/launch smoke tests across all desktop and mobile targets remain outstanding.

## Additional implementation gaps confirmed during repository review

### Native Android IDE
- The Android IDE is a separate Kotlin/Jetpack Compose application and does not use WebView.
- It currently provides local project/file management, a Z editor, a live preview, compiler diagnostics and a runtime debugger.
- It is explicitly an MVP: the mobile compiler supports a documented subset rather than full desktop compiler parity; the editor is not Monaco-class; breakpoints and instruction stepping are not implemented.
- Its Build Center now offers an Android Export & Build APK action. It writes the Android source ZIP to shared Download and hands off to Termux for Gradle compilation. The external toolchain must already include JDK 17, Gradle 8.9+ and Android SDK platform 35; the full SDK/emulator is not bundled. It is not an in-app Gradle daemon, and Windows/macOS/Linux packages still require their host platforms.
- The Android IDE's SDK Manager installs Termux package groups, not a complete Android SDK/emulator or Windows/macOS toolchains.
- Its integrated shell runs with normal Android app-process permissions. It is not a filesystem jail or a full Kali Linux/NetHunter environment. A Termux diagnostic now reports device kernel, root availability and NetHunter rootfs state; Rootless uses PRoot, while privileged features require a compatible rooted device and NetHunter kernel.

### Release-status rule
A workflow existing in the repository is not proof that its output is ready. The Android IDE APK, generated Android APK, Windows EXE, Linux packages and macOS DMG each require a successful current-run artifact upload and a smoke test. Source-bundle export must be labelled separately from native artifact build. The generated iOS app backend and Xcode simulator workflow exist, but signed IPA export still needs owner-provided Apple signing credentials. A native iOS IDE client does not exist.


## Z language grammar contract

The current implemented grammar is recorded in this acceptance document until a dedicated versioned language specification can be created. Source uses dot-counted element tags with exact matching close names and dot counts; properties use `name: value.`; comments begin with `//`; values may be multilingual while identifiers/property names are ASCII and case-sensitive. Page references use `file:#pageName.` and element references use `element:#elementId`. The behavior model keeps `work`, `task`, `action`, `activity`, `act as` and `act changer` distinct. `receiving data` / `sending data` blocks require `api service`, `value` and dot-prefixed `format`. Conditional syntax is deliberately unsupported; `if`, `else`, `elseif`, `switch`, `case` and `when` are rejected. No new syntax should be inferred from backend implementation details. The exact property catalogue, media-binding syntax, data schemas and full behavior-step catalogue remain author-approval items.
