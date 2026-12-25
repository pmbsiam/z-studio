# Z Studio compiler architecture — initial implementation

**Status:** Implemented foundation, not a complete Z compiler. The architecture deliberately separates approved source syntax from internal runtime representation.

## Pipeline

`source.z` → line lexer → structural AST parser → semantic analysis → confined project resolver → future approved behavior-lowering stage → typed behavior runtime.

The editor runs the lexer, parser and semantic analyzer on the active file and displays source-located diagnostics. The project resolver is exported separately from `src/compiler/node.ts` so Node filesystem APIs cannot leak into the browser renderer bundle. The Electron main process now opens a selected project directory, resolves `index.z` and reachable pages, and passes only source text plus diagnostics to the renderer. The Explorer lists the resolved pages, switches the active editor document, and saves only pages registered in the active project session. Filesystem paths remain in the main process.

## Semantic analysis

`analyzeZDocument(document)` currently:
- Builds a case-sensitive element symbol table.
- Builds per-element effective-property maps in source order, so the last declaration of the same property wins.
- Collects `file:#identifier` page dependencies and the approved `act changer: complete act as then load #page.z.` destination, including declarations at the document root.
- Extracts `act as` role metadata with an optional element ID scope.
- Validates approved position values and basic width/height numeric values and units.
- Rejects empty `act as`, `act changer` and `error` declarations.
- Reports source-located diagnostics without executing source values.

This is an initial semantic pass. Full type inference, expression checking, data-flow analysis, component scope rules and platform capability analysis remain future work.

## Secure multi-file resolver

`loadZProject(directory, entry = "index")`:
- Uses `index.z` as the default project entry.
- Accepts only case-sensitive ASCII page identifiers and appends `.z` itself.
- Never accepts a source-provided filesystem path.
- Canonicalizes the selected project root and checks resolved files remain inside it.
- Rejects symlink pages, file identity changes during open, exact-case mismatches, non-regular files and invalid UTF-8.
- Refuses `secrets.z` as a page or import.
- Enforces 2 MiB per source file, 128 reachable files and 32 import levels.
- Loads only statically declared `file:#name` dependencies; cycles are bounded by the visited-file set.
- Returns a file map and source-located diagnostics for missing or prohibited references.

The selected project directory is a trusted user choice. The resolver is not a general-purpose filesystem API and does not grant project code arbitrary file access.

## Behavior runtime — internal IR only

The source grammar for behavior declarations is not yet frozen. The runtime therefore accepts a typed internal `ZBehaviorProgram`; it does **not** claim to parse new author-facing Z syntax.

The internal model keeps the author's concepts separate:
- **work** binds an element ID from the semantic symbol table to one task. The program must include the declared element symbol list.
- **task** selects one action.
- **action** is an ordered sequence of typed steps.
- **activity** binds an approved trigger (`click` or `pointer touch`) to the task assigned to that element.
- **act as** is extracted by semantic analysis as bounded page/element role metadata.
- **act changer** is represented as a page transition that runs only after its associated task completes successfully. Transition targets must exist in the loaded project page symbol list.

Current action steps:
- `set state` — write a primitive value into runtime-local state.
- `navigate` — call the trusted host navigation adapter with a page identifier.
- `wait` — cancellable delay within the configured maximum.
- `call capability` — call only a capability explicitly registered by the trusted host.

Safety behavior:
- No `eval`, JavaScript source execution, HTML interpretation, dynamic module loading, arbitrary URL fetching or implicit provider integration.
- Unknown task/action/capability/trigger, element ID or page references fail closed; navigation is limited to pages declared by the loaded project.
- Capability lookup uses own properties only; inherited object methods are not capabilities.
- Host adapter exceptions are redacted in returned runtime errors.
- Task steps execute sequentially; cancellation uses `AbortSignal`.
- Defaults: at most 100 steps per action, 30 seconds per wait and 8 concurrent tasks. Hard configuration ceilings are 1,000 steps, 120 seconds and 32 concurrent tasks.
- Navigation to `secrets` is prohibited.
- An `act changer` transition is not run after task failure or cancellation.

Host adapters are privileged integration boundaries. A future adapter must independently enforce authentication, authorization, OS permissions, endpoint allowlists, rate limits and cancellation. The runtime does not provide a database, API client, OAuth flow, device permission broker or hardware implementation.

## Current limitations

- No author-facing grammar has been approved for work/task/action/activity blocks; do not write or document the internal TypeScript IR as Z source syntax.
- The editor does not yet load a whole project into a navigable multi-file workspace.
- The `behavior-lowering.ts` stage lowers the v0.1 `work`/`task`/`action`/`activity` declarations into the typed `ZBehaviorProgram` IR. The live preview dispatches click and touch events into the runtime. Navigation steps are included in static dependency resolution. The preview has no external capability adapters by default; a `call capability` step fails closed until a trusted host adapter is explicitly registered.
- No real database, authentication provider, network integration, browser export backend or Kotlin/Gradle Android backend is implemented by these modules.
- No production security certification is implied.

## Verification

The Node test suite covers semantic property resolution, invalid semantic values, project dependency loading, missing imports, secret-file rejection, symlink rejection (on platforms where the test can create symlinks), work/task/action/activity execution, trusted capability requirements, cancellation, concurrency limits, act-as role metadata, success-only act-changer navigation and adapter-error redaction.


## Extended compiler, permissions and backend contracts (2026-12-25)

### Typed expression validation

`validateZExpression` type-checks a compiler-internal typed expression AST against a case-sensitive symbol environment. It supports primitive, nullable, list, map and record types; literals and symbol references; grouping; unary numeric/logical operations; arithmetic; text concatenation; equality and ordering comparisons; boolean operations; record member access; and typed collection indexing. It rejects unknown symbols, incompatible operands, implicit nullable unwrapping, invalid structural type metadata, cyclic/oversized expression trees and statically evident division/remainder by zero. Full inferred structural types are returned alongside a compatibility summary.

**Important grammar boundary:** these are internal operation names and AST nodes, not approved Z source tokens or syntax. The ZSPEC-61 operator tokens, precedence table and expression grammar remain open. The checker does not parse expression text and is not yet wired to source properties; it must be connected only after the author approves the grammar and the parser can preserve exact source spans.

### Project-wide linker

`linkZProject` builds deterministic, case-sensitive project symbols for every resolved page and every page-scoped element. Page identities use `page:<name>`; element identities use `element:<page>:<id>`. `resolveZProjectSymbol` resolves page names or an element inside an explicitly named page and never falls back to case-insensitive matching. The compiled-project result exposes the link index for downstream compiler and IDE services. All statically collected page references are checked against the resolved page symbol table and produce source-located diagnostics when missing or differently cased.\n\nElement IDs remain page-scoped: two pages may each contain `sharedButton` without collision. No cross-page element-reference syntax, global element visibility, module aliasing, import namespaces or export rules are inferred. Those require explicit author approval before they become language behavior.

### Capability broker and permission lifecycle

`ZCapabilityBroker` is a host-owned, deny-by-default broker. Each capability registration requires a host input type guard; the broker additionally clones and freezes bounded plain JSON input, rejecting accessors, prototype-bearing objects, unsafe keys, cycles, excessive depth/node counts and payloads above 64 KiB. Invocations recheck project-scoped grants, enforce per-capability concurrency and timeout limits, link external cancellation, and fail closed after revoke. Generation counters prevent a delayed permission response from restoring a revoked grant. Project shutdown revokes active grants and aborts calls before platform teardown. Metadata-only audit callbacks never receive inputs, outputs or permission reasons. Grants are volatile; actual OS prompts, native resource cleanup and provider authorization remain responsibilities of trusted platform/provider adapters.

### Runtime/platform abstraction

`ZPlatformRegistry` and `ZPlatformSession` define explicit web/desktop/Android adapter contracts. A session validates its project ID and exact resolved page allowlist, tracks idle/starting/running/stopping/stopped/failed lifecycle states, prevents navigation outside the loaded project, and exposes capability request/invocation only when the selected adapter declares native support. Startup failure revokes project grants and attempts adapter cleanup. Shutdown cancels/revokes project capabilities before platform teardown and reports cleanup failures. Missing platform adapters and unsupported capabilities fail closed. Concrete Windows/macOS/Linux/Android adapters, OS permission prompts and real hardware access remain separate integration work.

### Web export

`exportZProjectWeb` emits one static HTML file per resolved page, escapes source text and applies a restrictive Content Security Policy with scripts disabled. This first exporter only maps a small allowlist of structural elements and static text. It does not execute behavior IR, perform a ZIP build, or emulate privileged capabilities; media source mapping, responsive layout fidelity, asset copying and navigation/runtime packaging remain unfinished.

### Native Android backend

`generateZAndroidProject` emits a Gradle Kotlin project using native Android Views and no WebView. It includes Gradle Kotlin DSL, Android manifest and a native page navigator. This is a scaffold backend, not full Z-to-Android translation: control properties, media, behavior IR, capability permission UI, Gradle wrapper, APK/AAB build, signing and real-device validation remain release gates. The generator never claims an APK exists.
