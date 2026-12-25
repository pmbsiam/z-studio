# Security and Privacy Requirements

## Secrets
Never place API keys, OAuth secrets, refresh tokens, signing keys, keystores or passwords in Git. Use OS credential storage locally and encrypted secret stores in CI/cloud. Redact secrets from logs and diagnostics.

## Authentication
Prefer OAuth authorization-code with PKCE for desktop/public clients. Use short-lived tokens, least-privilege scopes, state/nonce validation, secure redirect handling and revocation. Never embed confidential client secrets in desktop/mobile binaries.

## Data handling
Document collected data, purpose, destination, retention, deletion/export behavior and cross-border transfer implications. Validate request/response schemas and use TLS. Avoid collecting unnecessary data.

## Permissions
Ask at point of use, explain why, handle denial gracefully and provide revoke controls. Never claim access unless OS/provider confirms it.

## Supply chain
Pin dependencies where practical, review licenses, scan dependencies, generate build provenance and keep signing credentials outside source control.

## Diagnostics
Use structured logs with redaction and stable error codes. Never log authorization headers, tokens, private data or full request bodies by default.