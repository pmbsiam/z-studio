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