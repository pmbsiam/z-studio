# Z Studio Threat Model — Initial Review

**Status:** Initial engineering threat model, not an independent security assessment.  
**Scope:** Windows-first Electron desktop shell, .z project loading, secrets.z, Z compiler/preview, and current Supabase adapters.  
**Last reviewed:** 2026-12-25.

## Security objectives

1. Project source must not gain arbitrary filesystem, process, network, or operating-system access.
2. Secret values and authentication tokens must remain outside renderer state, editor buffers, logs, source maps, and generated public artifacts.
3. A Z program may invoke only explicitly registered capabilities with bounded, validated inputs.
4. Provider authorization must remain enforced by the provider (for Supabase, grants and RLS); a client-side permission check is not an authorization boundary.
5. Unsupported syntax and unavailable capabilities must fail closed and must never be reported as successful operations.

## Assets

- Provider credentials and user access/refresh tokens.
- Encrypted project secret vault and its encryption key material managed by the OS.
- User project source and generated artifacts.
- Local project filesystem contents outside the selected project root.
- Authenticated provider sessions and user data.
- Integrity of compiler output, runtime state, and release packages.

## Trust boundaries

| Boundary | Untrusted input | Required control |
|---|---|---|
| Z source → lexer/parser | Arbitrary project text | Strict grammar, source-located errors, resource limits |
| Project resolver → filesystem | Source-declared page identifiers | Canonical root confinement, exact-case checks, symlink rejection, size/depth/file-count limits |
| Renderer → Electron main | Renderer IPC arguments | Trusted-frame validation, narrow preload API, per-operation validation |
| Renderer → preview runtime | User-authored declarations and events | Typed IR only, allowlisted operations, bounded steps/concurrency/waits |
| Main process → secrets vault | Secret names and values | OS-backed encryption, size/name validation, atomic writes, no plaintext fallback |
| Main process → Supabase | User input, project configuration, provider responses | HTTPS origin validation, redirect rejection, bounded requests/responses, key restrictions, RLS |
| Build pipeline → release artifact | Source, dependencies, generated bundles | Dependency audit, typecheck, tests, artifact secret scan |

## Threats and current mitigations

### Malicious or malformed project source
- **Threats:** parser confusion, malformed nesting, path traversal, oversized imports, secret-file import, executable content injection.
- **Current mitigations:** strict line parser; mandatory terminators; exact closing tag/depth checks; restricted page identifiers; project-root confinement; symlink and file-identity checks; UTF-8 and resource limits; no eval, HTML interpretation, or dynamic module loading in the behavior runtime.
- **Remaining work:** fuzz the lexer/parser/resolver; expand AST/semantic resource limits; verify safe rendering for every supported element/property; add project-wide linking and capability analysis.

### Renderer compromise or malicious IPC caller
- **Threats:** renderer attempts filesystem access, arbitrary IPC, navigation, new windows, permission escalation, or secret extraction.
- **Current mitigations:** context isolation, sandbox, disabled Node integration, narrow frozen preload API, trusted main-frame IPC checks, restrictive navigation/window/permission handling.
- **Remaining work:** systematic IPC schema validation audit, CSP regression tests, Electron security review, test against compromised-renderer scenarios.

### Secret disclosure
- **Threats:** plaintext secret files, secrets in renderer, logs, source maps, crash reports, or distributable bundles.
- **Current mitigations:** OS-backed asynchronous safeStorage; refuse plaintext fallback; Linux backend quality check; encrypted vault envelope; atomic writes; bounded secret values; tokens remain in main process; artifact scanner.
- **Remaining work:** platform-specific key lifecycle/backup/recovery review; test Windows/macOS/Linux secure storage; scan every artifact format and source map; review crash/diagnostic telemetry before enabling it.

### Capability abuse and confused deputy
- **Threats:** Z source invokes unapproved host functions, supplies attacker-controlled identifiers, exceeds resource limits, or mistakes UI role metadata for authorization.
- **Current mitigations:** typed internal behavior IR; explicit host adapter registration; deny-by-default project/capability grants; mandatory host input validators; bounded plain-JSON input (64 KiB, depth and node ceilings); per-capability concurrency and timeout limits; invocation cancellation; generation counters that prevent stale permission responses restoring a revoked grant; project-wide revocation before platform teardown; metadata-only audit events; redacted adapter errors; role metadata grants no capability.
- **Remaining work:** concrete OS permission prompts and platform-specific resource adapters, user-facing consent/revoke UI, persistent consent policy (if approved), audit retention policy, provider-specific input schemas, and live device permission tests. The broker's grant is not a substitute for provider authorization or OS permission.

### Provider/API abuse
- **Threats:** SSRF, redirect-based origin changes, privileged key exposure, unbounded requests, unauthorized data access.
- **Current mitigations:** Supabase HTTPS project-origin validation, redirect rejection, bounded request/response sizes and duration, publishable/anon keys only, service-role rejection, explicit mutation filters, provider-side RLS.
- **Remaining work:** general network broker, DNS/IP and redirect revalidation for any future generic HTTP support, quotas/rate limits, retry/idempotency rules, live sandbox tests, OAuth revoke and MFA/recovery lifecycle.

### Authentication callback abuse
- **Threats:** forged/deferred deep-link callbacks, replayed authorization codes, flow confusion, verifier theft.
- **Current mitigations:** PKCE S256, cryptographically random verifier and flow ID, encrypted pending verifier, strict callback scheme/host/path checks, flow matching, one-time code exchange, bounded pending-flow lifetime, token persistence in main process only.
- **Remaining work:** test malicious deep-link permutations on clean Windows/macOS/Linux installs; provider-specific live OAuth tests; revoke/logout semantics; MFA and recovery/change-password flows.

## Security invariants

- Never store service-role/admin/private signing credentials in .z source, renderer state, generated web bundles, APK/AAB, or public repositories.
- Never accept a filesystem path from Z source as a project import.
- Never execute Z source as JavaScript, HTML, shell, or dynamic module code.
- Never treat act-as text as an authorization grant.
- Never claim a provider action succeeded without an actual adapter response.
- If OS-backed encryption is unavailable, refuse to persist secrets rather than falling back to plaintext.
- If a capability is unsupported or not granted, fail closed with a diagnostic.

## Release gates still required

- Independent security review and documented threat-model sign-off.
- Fuzz and adversarial tests for parser, resolver, IPC, callback, and capability boundaries.
- Clean-machine Windows installer/portable testing and macOS/Linux secure-storage validation.
- Real provider sandbox tests, token revocation checks, and rate-limit/quota tests.
- Web ZIP and Android APK/AAB secret scans, including source maps and embedded resources.
- Android runtime permission mapping and user-consent UX before any device capability is exposed.

**Conclusion:** The current desktop shell and selected compiler/auth/provider boundaries have meaningful defense-in-depth controls. This document does not certify the unfinished compiler, generic network engine, Android runtime, integrations, or product as production-secure.
