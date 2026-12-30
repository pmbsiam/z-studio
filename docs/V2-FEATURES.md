# Z Studio V2 — implementation contract

V2 continues the existing Z compiler and project format. It does not replace the language with JavaScript or silently translate unsupported features into fake success.

## API calls from Z

The behavior engine exposes a trusted `apiRequest` capability. An action step can call any HTTPS API regardless of the server implementation language; HTTP is the transport, while the response format is selected or inferred.

Example:

```z
button..
  id: loadData.
  text: Load API data.
button..

work: element:#loadData task:#loadItems.
task: #loadItems action:#requestItems.
action: #requestItems call capability apiRequest input {"url":"https://api.example.com/v1/items","method":"GET","responseFormat":"json"}.
activity: element:#loadData on click task:#loadItems.
```

Supported response formats:
- `auto`: infer JSON, XML, text or binary from Content-Type.
- `json`: parse JSON into typed runtime data.
- `xml`: return XML as text; it is never evaluated as markup.
- `text`: return UTF-8 text.
- `binary`: return base64 data.

Supported methods are GET, POST, PUT, PATCH, DELETE and HEAD. JSON request bodies are the default; text bodies can be selected explicitly. Requests have a 1 MiB body limit, a 5 MiB response limit, a bounded timeout and no automatic redirects. HTTPS is mandatory. Private, loopback, link-local and reserved destinations are blocked. Sensitive authentication headers must be supplied through the encrypted project secret vault, never hardcoded into source.

Example using a stored API token:

```z
action: #requestItems call capability apiRequest input {"url":"https://api.example.com/v1/items","method":"GET","responseFormat":"json","secretName":"SERVICE_TOKEN","secretHeader":"Authorization"}.
```

Add `SERVICE_TOKEN` through the Secrets panel. The secret value is not exposed to renderer code or exported into web, APK or AAB files.

Web ZIP/PWA output currently blocks native-only capability calls. A web deployment requires an explicitly trusted browser/server API adapter; the desktop API bridge is not copied into public client assets.

## Integrated terminal

The Terminal panel runs commands explicitly submitted by the developer through the host OS shell, with the opened project as its initial working directory. It uses a filtered environment, a 120-second command ceiling and a 200,000-character output ceiling. It is a host shell, not a bundled Kali Linux distribution or a PTY emulator; Linux tools such as apt, bash or package managers exist only when installed on the host. Terminal commands are powerful and can modify host files, so commands should be reviewed before execution.

## Web and PWA

Web export creates a ZIP containing HTML, CSS, the Z runtime, a web app manifest, an SVG app icon, a service worker and registration code. Serve it over HTTPS (or localhost) for PWA installation and offline caching. The service worker caches the project entry and common runtime assets; other same-origin pages are cached as they are first visited.

## Platform outputs and honest build status

| Target | V2 output | Build constraints |
|---|---|---|
| Web | ZIP website | Runs on supported hosts |
| PWA | Manifest + service worker inside website ZIP | HTTPS/localhost hosting required |
| Android | Debug APK and debug-signed AAB | Android SDK/JDK; configure your own upload keystore for Google Play release |
| Windows | EXE installer/portable | Windows host |
| Windows | EXE installer/portable and MSIX | Windows SDK MakeAppx; unsigned MSIX unless a trusted signing certificate is configured |
| Linux | AppImage / DEB | Linux host |
| macOS | DMG | macOS host |
| iOS | SwiftUI simulator project/app ZIP only at this stage | Device IPA export is not implemented yet; it requires macOS/Xcode, Apple signing identity and provisioning profile |

A generated source project, simulator app, unsigned installer or CI artifact is not a verified installable release. Build Center and release notes must show the actual artifact type, signing state and test evidence. Android AAB currently uses the debug build variant and is not a Play Store release. Windows MSIX and desktop EXE packages are unsigned unless a trusted signing identity is configured. Device IPA export is still outstanding; do not relabel the simulator app ZIP as an IPA. If a target host or signing identity is missing, the UI must report the blocker instead of claiming a completed build.

## Size budget

Each base desktop installer must stay below 1 GB. The compiler, IDE, core runtime, language tooling and build orchestration belong in the base app. Large Android SDKs, emulators, Xcode, optional language runtimes and platform packaging tools are installed or connected on demand and verified by version/hash. The size ceiling applies to each downloaded base installer, not to a project or SDK cache.
