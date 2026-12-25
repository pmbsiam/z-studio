# Service Integration Catalogue

This is a requested integration roadmap, not a claim that these services are already connected. Each adapter must use current official documentation and be tested against a sandbox or authorized account.

## Requested providers
- GitHub: OAuth/GitHub App, repositories, contents, branches, commits, pull requests, Actions, releases and webhooks.
- Firebase: Authentication, Firestore, Realtime Database, Storage, Cloud Messaging, App Distribution and Crashlytics.
- Google Cloud: IAM-scoped APIs, Cloud Build, Cloud Run, Artifact Registry, Storage and logging.
- Agora: RTC voice/video, signaling, token generation and channel lifecycle.
- ZEGOCLOUD: real-time communication integration using the official ZEGOCLOUD website and current SDK/API documentation. Evaluate voice/video calls, live streaming, signaling, room/channel lifecycle, token generation, recording and platform-specific SDK support; implement only features confirmed in current official docs.
- Cloudinary: media management integration for image/video/raw asset upload, asset delivery, transformations and management APIs. Store cloud name, API key and API secret securely; perform signed uploads and administrative API calls on a trusted backend. For browser/mobile uploads, use restricted unsigned upload presets or short-lived server-generated signatures; never expose API secret in client code.
- OpenAI / ChatGPT: official OpenAI API, project-scoped credentials, usage limits and model availability.
- Claude (Anthropic): Claude Messages API and other supported platform APIs; Developer API key or supported short-lived identity flow. Keep credentials server-side and distinguish Developer API keys from Admin API keys.
- Google Gemini / Google AI Studio: Gemini API credentials, models and quotas; Studio UI is not itself an API.
- DeepSeek: official API, model list, authentication and quotas.
- Meta / Meta for Developers: Graph API, OAuth, app permissions, app review and webhooks.
- Supabase: project URL, publishable key, secret key handling, Auth, Database, Storage, Edge Functions and Realtime.
- Vercel: OAuth/token, projects, deployments, environment variables, domains and logs.
- Netlify: OAuth/token, sites, builds, deploys, environment and functions.
- Git clone/Git: local Git or embedded implementation, clone/fetch/pull/branch/commit/push, credential helper and SSH.

## Provider-specific notes

### Claude (Anthropic)\nUse the official Claude Platform API and current SDK/API reference. Developer API keys call Claude; Admin API keys are for organization administration and are not interchangeable. Prefer CLI sign-in for local developer workflows or workload identity for supported server/CI deployments.\n\n### Cloudinary\nUse the Cloud Name as an environment identifier, API Key as the public account identifier where required, and API Secret only on trusted backend services. Signed upload signatures must be generated server-side. Never embed API Secret in desktop renderer, browser JavaScript or mobile binaries.\n\n### ZEGOCLOUD\nIntegration remains blocked pending the exact official product URL/API documentation. The project must not invent an API base URL, SDK, authentication header or feature set.\n\n## Lifecycle
1. Confirm provider product, official docs and API version.
2. Register app/project if required.
3. Prefer OAuth/scoped identity; use API keys only where appropriate.
4. Collect credentials in a secure settings flow, never in chat or source files.
5. Validate scopes, account identity and a harmless read-only request.
6. Implement documented operations, quotas, retries, pagination, error mapping and revoke/disconnect.
7. Add contract tests, redacted diagnostics and status reporting.

## Secret storage
- Desktop: OS credential store (Windows Credential Manager/DPAPI-backed secure storage and platform equivalents).
- CI: encrypted CI secrets; cloud: provider secret manager/workload identity.
- Never commit tokens, private keys, signing keys or passwords.
- Public client configuration is not a secret. Supabase service-role keys must never ship in client apps.
- Support least privilege, rotation, expiry, revocation and log redaction.

An adapter is complete only after real authorized requests, validated responses, error/quota handling, tests, secure storage and disconnect/revoke are implemented.