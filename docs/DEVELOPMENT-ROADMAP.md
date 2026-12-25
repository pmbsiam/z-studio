# Z Studio Development Roadmap

The project follows dependency order. A polished desktop shell is not completion.

## Phase 0 — Specification and governance
- [ ] Collect and version the complete Z language specification from its author.
- [ ] Separate confirmed syntax from proposals and unresolved rules.
- [ ] Establish compatibility, test fixtures and versioning.
- [ ] Confirm exact vendor/product names for Zigo Cloud and 'clouad'.

## Phase 1 — Engineering foundation
- [ ] Stable repository layout, CI, lint, typecheck and automated tests.
- [ ] Threat model, secret handling, permission model and supported-platform matrix.
- [ ] Service adapter and device capability contracts.

## Phase 2 — Z language core
- [ ] Formal grammar, lexer, parser, AST, semantic analysis and diagnostics.
- [ ] Standard library and module/file resolution.
- [ ] Author-approved golden tests. Do not invent conditional syntax or silently accept unsupported syntax.

## Phase 3 — Runtime and backends
- [ ] Typed capability broker and permission lifecycle.
- [ ] Runtime and platform abstraction.
- [ ] Native Android backend and real APK/AAB pipeline.
- [ ] Other platform backends after compatibility design and tests.

## Phase 4 — Integrations
- [ ] Git/GitHub secure adapter.
- [ ] Google Cloud, Firebase and Supabase.
- [ ] OpenAI, Gemini and DeepSeek.
- [ ] Agora, Meta, Vercel and Netlify.
- [ ] Additional confirmed cloud providers.
- [ ] Per-adapter live/sandbox tests, quotas, revocation and diagnostics.

## Phase 5 — IDE
- [ ] Full editor, project explorer, language server and diagnostics.
- [ ] Visual designer and preview backed by the real Z runtime.
- [ ] Debugger, device manager, logs and profiling.
- [ ] Build, signing, packaging and release workflows.

## Phase 6 — Release readiness
- [ ] Windows installer and portable package tested on clean machines.
- [ ] Android APK/AAB installed and tested on real devices.
- [ ] Permission, privacy, security, integration and compatibility tests pass.
- [ ] Documentation and known limitations published.

A feature is complete only when implemented, tested on target devices/providers, documented, permission-checked and secure by default. UI mockups and placeholder success messages do not qualify.

## Verified progress update (2026-12-25)

The following implementation slices are now present in `main`:
- The specification draft records ZSPEC-01–60 as author-approved baseline decisions; ZSPEC-61–70 remain proposals pending explicit review.
- A structural grammar document describes only the currently implemented subset.
- A line lexer, structural AST parser and source-located diagnostics are implemented.
- Initial parser checks cover tag/dot nesting, mandatory property terminators, duplicate IDs, restricted file references, canonical case-sensitive `element:#identifier` references, rejection of `@` as an element-reference alias, and heuristic hard-coded credential detection.
- Monaco markers and the output panel display parser diagnostics.
- A restricted live preview renders a small allowlisted UI subset. Text remains text, style values are allowlisted, and no author-authored event/action code is executed.
- Windows CI has a verified successful checkpoint at commit `900f95b55da5cbbcd983a08572aa1906a6cfc373`, including type-check, parser tests, Windows installer, portable package and artifact upload.

### Still blocking a complete release

- Full semantic/type analysis, expression system, approved work/task/action/activity grammar and executable runtime.
- Project-root resolver with traversal/symlink tests and multi-file `index.z` loading.
- Complete secret scanner and artifact scan across every release format; independent security review.
- Reproducible dependency lockfile and clean dependency audit.
- General network/integration engine, OAuth/webhooks/GraphQL/WebSocket, additional provider adapters, OAuth/PKCE provider login, MFA, recovery/change-password flows, Realtime/Storage, and provider-specific live tests. Email/password Supabase Auth sign-up/sign-in, encrypted refresh-token persistence, demand-driven token refresh, local sign-out, and the restricted PostgREST adapter are implemented; no live provider account has been verified.
- Device capability broker and Android permission lifecycle.
- Web ZIP backend and native Kotlin/Gradle Android project/APK/AAB backend.
- Real-device testing, debugger/profiler, clean-machine installer testing and release signing.

A successful Windows build checkpoint is not a completed Z language implementation or a production security certification. Newer commits must pass their own CI run before being treated as verified.


## Compiler foundation implementation update (2026-12-25)

Implemented and added to the test build:
- Semantic pass with case-sensitive symbols, effective-property maps (last declaration wins), page-reference collection, and initial dimension/position/role validation.
- index.z project loader with project-root confinement, exact-case page names, symlink and file-identity checks, UTF-8 validation, a 2 MiB per-file limit, 128-file limit and 32-level dependency limit. secrets.z is not importable.
- Typed internal behavior runtime preserving the separate work → task → action → activity model, with act-as metadata and success-only act-changer navigation.
- Sequential action steps for primitive state updates, host navigation, bounded cancellable waits and explicitly registered host capabilities.
- Runtime ceilings, task cancellation, capability allowlisting and redacted host-adapter failures.
- Semantic diagnostics are now shown in the editor.

See [COMPILER-ARCHITECTURE.md](COMPILER-ARCHITECTURE.md) for exact contracts and limitations.

### Still not complete
- The behavior source grammar is not yet approved; internal TypeScript IR is not Z source syntax.
- The project loader is not yet connected to a multi-file Explorer UI.
- The v0.1 behavior grammar now lowers source to typed IR and preview click/touch events dispatch into the runtime. Explorer file operations, an OS-encrypted secrets vault and a restricted Supabase PostgREST capability are now implemented. Remaining work: additional trusted adapters, richer project-wide semantic linking, editor diagnostics for lowering positions, Auth/session lifecycle, and broader behavior tests.
- Full type system, expression analysis, data-flow analysis, database/API/OAuth adapters, device capability broker, Web ZIP backend and Android Kotlin/Gradle backend remain unfinished.


## Encrypted secrets and first provider adapter update (2026-12-25)

Implemented on `main`:
- Project Secrets panel stores values in `secrets.z` using Electron's asynchronous OS-backed `safeStorage` APIs. The app refuses plaintext fallback; on Linux it rejects the `basic_text` backend. Secret values are never returned to the renderer.
- The vault is project-root confined, rejects symlink/non-regular vault files, has per-value and total-size limits, writes atomically, and supports OS-key rotation.
- The runtime now has a main-process `supabaseQuery` capability for bounded PostgREST `select`, `insert`, `update` and `delete`.
- Supabase requests accept only HTTPS project origins on `*.supabase.co`, reject redirects, use publishable or legacy anon credentials, optionally use a user JWT, reject service-role/secret keys, validate identifiers and filters, and bound request/response sizes and duration.
- Update/delete operations require explicit filters. Database authorization remains governed by Supabase table grants and RLS; no privileged key is supported.
- Automated tests cover URL restrictions, query shaping, publishable-key headers, service-role rejection, mutation filters and provider errors.

Still incomplete: real Supabase Auth login/session refresh, realtime subscriptions, Storage, Edge Functions, schema/migration management, broader provider adapters, OAuth flows, and live testing against a user-owned Supabase project. No live connection is claimed until credentials are configured and a provider request succeeds.


## Supabase Auth implementation update (2026-12-25)

The desktop main process now provides email/password sign-up and sign-in, handles email-confirmation-required responses, persists access/refresh tokens only inside the OS-encrypted project vault, refreshes near-expiry sessions before Auth-state reads and database calls, and signs out with the local session scope. The renderer receives only minimal account metadata and never receives access or refresh tokens. PostgREST calls automatically use the saved authenticated user's access token so Supabase RLS can apply the user's policies.

Automated tests exercise sign-in, confirmation-required signup, refresh-token rotation, local sign-out, malformed credentials and privileged-key rejection with mocked HTTP responses. These tests verify request shaping and local behavior only; they do not prove connectivity to a user-owned Supabase project. OAuth/PKCE, MFA, recovery/change-password, Realtime and Storage remain future work.


## Native Supabase OAuth and PKCE update (2026-12-25)

Z Studio now creates PKCE verifier/challenge pairs using cryptographically secure random bytes and SHA-256. Email/password signup sends the PKCE challenge and zstudio://auth/callback?flow=... redirect to Supabase, preserving the verifier only in the encrypted project vault. Social sign-in uses the Supabase authorize endpoint with an explicit provider allowlist and the same PKCE callback scheme. The Electron main process registers the custom protocol, handles cold-start and second-instance callbacks, verifies the per-flow identifier, exchanges the one-time code server-side, persists the resulting session encrypted, and notifies the renderer with status only.

Supported OAuth provider identifiers currently include Google, GitHub, Discord, Facebook, Apple, Azure, Bitbucket, Figma, GitLab, Kakao, Keycloak, LinkedIn OIDC, Notion, Slack OIDC, Snapchat, Spotify, Twitch, Twitter, WorkOS and Zoom. Each provider still needs to be enabled/configured in the user's Supabase Auth dashboard. The redirect pattern zstudio://auth/callback* must be added to the project's Auth URL allowlist to permit the per-flow query parameter. Email confirmation uses Supabase's configured confirmation URL with the same redirect target.

Automated tests cover verifier/challenge shape, S256 OAuth URL construction, provider/callback allowlisting, PKCE signup parameters and one-time code exchange. Tests use mocked HTTP responses; live provider/email delivery remains unverified. MFA, password recovery/change and email-change flows remain future work.


## Latest implementation and verification checkpoint (2026-12-25)

### Verified CI checkpoint

Commit `a84bef9e3ca5b0917f93e61f025e5562942d4a1d` completed GitHub Actions successfully (run [51803442658](https://github.com/pmbsiam/z-studio/actions/runs/51803442658)):
- Dependency security audit passed.
- TypeScript type-check passed.
- Automated test suite passed (58 tests at that checkpoint).
- Windows NSIS installer and portable package built.
- Packaged-artifact secret scan passed.
- Windows package upload passed.

This verifies the exact commit above only. It does not certify the product or later commits.

### New work added after that checkpoint

- Added structural golden tests covering nested AST shape, Unicode text values, indentation-independent parsing, mandatory terminators, exact closing pairs, property-order independence and last-declaration-wins behavior.
- Updated the test command to execute all `tests/*.test.cjs` suites, so the golden tests run in CI.
- Added [THREAT-MODEL.md](THREAT-MODEL.md), an initial documented threat model with assets, trust boundaries, mitigations, security invariants and remaining release gates. It is explicitly not an independent security assessment.

### Verification pending for newer commits

The golden-test commit `d6e8bd733a49bac15d1c7f52d4a8b2b18aec8c99` has passed dependency audit, type-check and automated tests in run [51804143263](https://github.com/pmbsiam/z-studio/actions/runs/51804143263) at the time of this update; Windows packaging, artifact scan and upload were still running. The later documentation commit is also awaiting its own CI run. Do not mark these commits fully green until their complete workflows succeed.

### Remaining work by dependency

- **Phase 0:** ZSPEC-61–70 require author review; complete language specification and version compatibility policy are not frozen; confirm exact Zigo Cloud and 'clouad' product identities.
- **Phase 1:** initial threat model exists, but independent review, full permission model, supported-platform matrix, service/device capability contracts, lockfile/reproducible installation and complete lint/security regression gates remain.
- **Phase 2:** lexer/parser/AST, initial semantic analysis, project resolver and v0.1 behavior lowering exist. Full type system, expressions, data-flow analysis, project-wide semantic linking, standard library, fuzz tests and complete author-approved golden coverage remain.
- **Phase 3:** typed internal runtime exists. A production capability broker, OS permission lifecycle, platform abstraction, Web ZIP backend, Kotlin/Gradle Android backend and real APK/AAB pipeline remain.
- **Phase 4:** Supabase REST and Auth/OAuth/PKCE adapters exist but have only mocked automated HTTP verification; live provider verification, MFA/recovery, Realtime, Storage and the other provider adapters remain.
- **Phase 5:** editor, explorer foundation, diagnostics and restricted preview exist. Full language server, runtime-backed visual designer, debugger, device manager and profiling remain.
- **Phase 6:** one Windows CI commit built and uploaded installer/portable artifacts. Clean-machine validation, Android real-device tests, release signing, cross-platform validation and independent security sign-off remain.

A successful CI workflow is a necessary engineering gate, not proof that every roadmap phase is complete.


## Compiler and backend implementation update (2026-12-25)

New source modules are now present:
- Typed expression AST validation with type diagnostics. This is not yet connected to author-facing Z expression syntax; no grammar was invented.
- Project-wide page and page-scoped element symbol linker; project compilation includes linker diagnostics.
- Host-owned typed capability broker with deny-by-default registration, explicit permission request, project/capability scoped grants, cancellation and revocation.
- Runtime platform registry/session contracts for web, desktop and Android adapters.
- Static web HTML export with escaped source text and script-disabled CSP.
- Native Kotlin/Android Views Gradle project generator; no WebView.

These are implementation foundations, not full completion of the six requested workstreams. Outstanding gates:
- Complete grammar-approved type system, expression parser, source-span diagnostics, data-flow checks and symbol visibility rules.
- OS-backed permission prompts, durable consent policy, per-operation authorization and concrete platform adapters.
- Full dynamic web runtime, assets, routing, ZIP packaging and browser tests.
- Full Z control/media/behavior lowering to Kotlin, Gradle wrapper, SDK build pipeline, APK/AAB signing, emulator/device tests.
- Dedicated tests and a successful CI run for the new modules. Do not describe the latest main commit as green until the complete workflow passes.
