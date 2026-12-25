# Z Studio Security Baseline

## Implemented desktop-shell controls

- Electron renderer uses context isolation, disabled Node integration, sandboxing, web security, no webviews and no insecure-content loading.
- Renderer-created windows and cross-document navigation are denied.
- Browser permission prompts are denied by default until a reviewed capability broker exists.
- Renderer IPC is restricted to the trusted main frame and configured application origin.
- The preload exposes a narrow, frozen API; it does not expose raw IPC or Node APIs.
- Open dialogs accept only `.z` files. Source reads and writes are limited to 2 MiB; symbolic links are rejected and the opened file identity is checked against the pre-open metadata.
- Renderer-supplied filesystem paths are not accepted for save operations. The main process remembers only paths selected through native open/save dialogs.
- Saves use a temporary sibling file followed by an atomic rename.
- A restrictive Content Security Policy is applied to the renderer. Packaged builds restrict renderer connections to the application origin; localhost development connections are enabled only in development.
- Local secret/environment files and signing-key formats are ignored by Git by default.

## Mandatory controls before compiler/runtime release

- Implement and test the Z lexer, parser, AST, semantic/type checker and compiler security passes.
- Implement secret scanning and prove private credentials cannot enter web ZIPs, source maps, APK/AAB files or logs.
- Implement canonical project-root file resolution with traversal and symlink-escape tests.
- Implement safe text rendering and context-aware escaping; no implicit HTML or script execution.
- Implement duplicate-ID checks, hidden-element hit-test/accessibility exclusion and component ID isolation.
- Implement capability allowlists, per-capability Android permission mapping and Web-target rejection of unsupported low-level code.
- Implement network destination allowlists, redirect/IP revalidation, SSRF protections, rate limits, bounded retries and idempotency handling.
- Implement typed expression evaluation with overflow, division-by-zero, recursion and resource limits.
- Implement secure storage, authorization, encryption/key management, transaction and migration tests.
- Add unit, integration, fuzz, dependency, artifact-secret-scan and cross-platform security tests.
- Add a reviewed dependency lockfile and repeatable CI installation; run dependency and release-artifact scanning.
- Obtain independent security review before describing the product as production-secure.

## Status semantics

A green status is permitted only when all mandatory release gates have passed on the exact release commit. The current desktop-shell changes are defense-in-depth hardening, not certification of the unfinished compiler, runtime, integrations or export backends.


## Initial compiler-stage controls now implemented

The initial Z lexer/parser now adds source-located blocking diagnostics for:
- malformed property statements and missing mandatory final periods;
- mismatched element closing tags, invalid dot-depth nesting and unclosed elements;
- duplicate IDs within one parsed file and canonical case-sensitive element-reference resolution (including rejection of `@` as an alias);
- file references that do not match the restricted `file:#name` identifier form;
- likely hard-coded credentials in sensitive property names and common token/key formats, with diagnostic messages that do not echo the detected value.

A Node built-in test suite covers these cases and case-sensitive IDs.

The Windows CI workflow now runs `npm audit --audit-level=moderate`, type-checks and executes the parser tests. Dependabot is configured for weekly npm and GitHub Actions dependency updates. The build also scans generated text bundles and the packaged Electron ASAR for known credential patterns and rejects private environment/signing-key files. Opaque executable and resource binaries are not scanned by that text-pattern pass; the scan is heuristic and does not replace provider-specific secret scanning or independent release review.

The first preview renderer now supports a restricted element/property allowlist. Display text is passed as React text children (never `dangerouslySetInnerHTML`), style values are validated before entering inline style objects, media URLs are limited to HTTPS without embedded credentials, and unsupported tags are shown as unsupported rather than dynamically interpreted. No Z-authored event code is executed by this preview yet.

This is an initial parser/preview guard, not a complete secret scanner, file resolver, network policy engine, capability broker or artifact scanner. Those release gates remain mandatory. This is an initial parser-stage guard, not a complete secret scanner, file resolver, safe renderer, network policy engine or artifact scanner. Those release gates remain mandatory.


## Implemented compiler/runtime boundary controls

The initial Node-only project resolver uses the selected canonical project directory as its sole page root. It appends the .z extension to restricted ASCII identifiers, rejects symlinks and file-identity changes during open, checks exact filename case, validates UTF-8, blocks secrets.z, and enforces 2 MiB per source file, 128 reachable files and 32 import levels. It never accepts a source-authored filesystem path.

The internal behavior runtime is not an arbitrary code executor. It accepts typed internal IR only; checks element and page symbols against the loaded project; validates work/task/action/activity references; permits only the explicitly supported click and pointer-touch triggers; uses own-property capability lookup; requires trusted host adapters; bounds action steps, waits and concurrency; supports AbortSignal cancellation; and redacts adapter exception details. Act-changer navigation occurs only after its task succeeds.

These are implementation controls with automated tests, not a claim that the entire Z runtime or every host adapter is secure. The future compiler lowering stage and every privileged adapter remain release-gated and must enforce the same trust boundaries.


## Explorer file operations and first desktop capability

The project Explorer can create, rename and delete regular `.z` pages only inside the canonical folder selected through the native directory picker. Names are restricted identifiers; `index.z` and `secrets.z` are reserved. Creation is exclusive (it never overwrites an existing page), rename refuses an existing destination, deletion is non-recursive, and renderer requests contain identifiers rather than filesystem paths. Unsaved content must be saved before rename; deletion requires a user confirmation. Reopen the project after rename/delete to recompute static dependency diagnostics.

The first desktop capability adapter is `clipboardWriteText`. It accepts only a text payload up to 100 KiB, is exposed through a single-purpose preload method, and calls Electron's clipboard API in the trusted main process. It does not grant clipboard read access or arbitrary IPC. Network, database, filesystem, camera, microphone and other privileged adapters remain unavailable until individually implemented and permission-reviewed. (The restricted Supabase data adapter is documented below.)


## Encrypted secrets vault and Supabase data capability

- The project Secrets panel never reads existing secret values back into the renderer. It exposes only secret names, set and delete operations.
- The main process uses Electron asynchronous safeStorage APIs and refuses to write when OS-backed encryption is unavailable or (on Linux) the selected backend is `basic_text` / `unknown`. It honors the API’s re-encryption signal for key rotation. The encrypted envelope is stored as `secrets.z` inside the selected project root; this filename remains excluded from project imports, the editor, and Git.
- The vault enforces restricted uppercase names, 8 KiB per value and 64 KiB total, validates the canonical project root, rejects symlink/non-regular vault files, and writes via a temporary sibling plus rename. The OS account that encrypted the file is required to decrypt it.
- The Supabase adapter runs in the Electron main process. Only HTTPS `*.supabase.co` origins are accepted; redirects are rejected. It supports bounded PostgREST select/insert/update/delete with identifier validation, 64 KiB request bodies, 256 KiB response bodies, a 15-second timeout and explicit filters for update/delete.
- Credentials are read only inside the main process. The adapter accepts a publishable key or legacy `anon` JWT and an optional user access token with the `authenticated` role. New publishable keys are sent only in the `apikey` header; the Authorization bearer header is used for a user JWT or legacy anon JWT. `sb_secret_` and `service_role` credentials are rejected. The adapter does not disable or bypass Supabase grants or RLS.
- The renderer can invoke only the named `supabaseQuery` capability; it cannot supply a URL, headers, arbitrary HTTP method, or raw secret values. Provider errors are returned as bounded generic messages rather than raw response bodies.
- The app does not create tables, alter policies, or claim that a project is connected until a user supplies valid project credentials and the provider confirms a request. Users must configure Data API access and correct RLS policies in their Supabase project.

This is a first constrained provider adapter, not a complete integration suite or a production-security certification. OS account compromise, malicious local processes, project folder access by other desktop applications, and database policy mistakes remain outside the guarantees of this vault.


## Supabase Auth account and session lifecycle

The desktop Supabase Auth adapter supports email/password sign-up, sign-in, refresh-token exchange and sign-out of the current device session. It calls only the configured Supabase project's public Auth endpoints over HTTPS; the project URL and publishable/legacy anon key are validated in the main process. Service-role and Supabase secret keys are rejected.

- Email and password are accepted only for the immediate sign-up/sign-in request. Passwords are not written to the project vault, source, logs or renderer storage.
- Access and refresh tokens are stored together as an internal, non-user-editable entry inside the OS-encrypted `secrets.z` vault. The renderer receives only the authenticated flag, user ID/email and expiry timestamp; it never receives either token.
- Before an Auth-state read or PostgREST operation, the main process refreshes a session when it is within 60 seconds of expiry. The rotated refresh token is atomically persisted before the next operation.
- Database requests automatically use the saved user's access token, so Supabase RLS evaluates the authenticated user. Without a saved session, the existing publishable/anon behavior remains.
- Sign-out requests `scope=local` and clears the local encrypted session only after the remote sign-out succeeds; other devices are not intentionally signed out.
- Sign-up correctly handles projects that require email confirmation: no authenticated session is claimed until Supabase returns one.

Email/password sign-in, email signup with PKCE, social OAuth authorization-code flow with PKCE, native `zstudio://auth/callback` deep-link handling, one-time code exchange, local sign-out, and encrypted session persistence are implemented. OAuth providers are explicitly allowlisted in the desktop adapter. PKCE verifier and a random per-flow identifier are persisted only in the encrypted project vault; callbacks must match the pending flow and use a bounded, one-time authorization code. Callback URL parsing rejects other schemes/hosts/paths, fragments, credentials, duplicate flow/code parameters and oversized URLs. Pending OAuth flows expire after 10 minutes; email-confirmation flows expire after 48 hours. The app registers a single-instance handler so callbacks are delivered to an existing window or queued until the user opens the project containing the encrypted verifier. Session refresh remains demand-driven (on Auth-state read and database calls), not a background timer.

For the desktop deep link, add `zstudio://auth/callback*` to the Supabase Auth URL Configuration allowlist so the per-request `flow` query parameter is accepted. The signup request includes the PKCE challenge and this redirect. Email confirmation must be enabled in Supabase Auth; PKCE email signup is not supported when email autoconfirm is enabled. Keep Supabase’s confirmation email link pointed at `{{ .ConfirmationURL }}` so Supabase verifies the email before redirecting to the app. OAuth provider client configuration must also be enabled in Supabase Auth.

No live user account or provider configuration was available for provider-side end-to-end verification; automated tests use mocked HTTP responses and do not claim a live Supabase connection. OAuth providers must be configured in the Supabase dashboard. MFA flows, password recovery/change, email-change verification, account deletion, and deep-link callback delivery after opening a different project remain outside this implementation.
