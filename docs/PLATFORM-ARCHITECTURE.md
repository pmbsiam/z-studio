# Z Studio Platform Architecture

Z Studio is a developer platform. The desktop IDE is a client of the platform, not the whole product. Z remains the developer-facing source language.

## Core subsystems
- Versioned Z specification, lexer, parser, AST, semantic analysis, diagnostics and tests.
- Compiler IR and native target backends.
- Runtime capability broker for files, network, camera, microphone, location, Bluetooth, USB, sensors, notifications and background work.
- Service adapter host for OAuth/API keys, webhooks, retries, quotas, pagination, schema validation and audit logs.
- Git/project/package/build/release system.
- IDE, preview, debugger and device manager.

## Data lifecycle
Every integration must define request, authentication, permission check, input validation, transport, provider response validation, normalized representation, presentation, redacted logging and failure recovery. No fake success or fabricated data.

## Adapter requirements
Document official API version, scopes, account/project IDs, supported operations, schemas, quotas, pagination, webhooks, regional constraints, retries, idempotency, errors and contract tests. Status values: planned, awaiting credentials, configured, connected, permission-limited, quota-limited, unsupported, error.

## Hardware capabilities
Each capability declares OS/device support, permission, hardware prerequisites, user-visible purpose, revocation and failure states. Unsupported hardware must return a clear unavailable result. OS permission cannot create absent hardware. The current platform session gates permission requests and invocation through the selected adapter's native-capability declaration, and only permits exact page identifiers in the resolved project. Session startup/shutdown coordinates project-scoped capability revocation and adapter cleanup. Concrete OS prompts and hardware adapters are not yet implemented.

## Non-goals
No universal unrestricted hardware access, no bypassing provider authentication/review/quotas, no hardcoded secrets, no simulated API/device success.