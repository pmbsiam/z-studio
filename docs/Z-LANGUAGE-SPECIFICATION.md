# Z Language Specification — Draft v0.1.0

**Status:** Consolidated working draft; policy decisions ZSPEC-01–50 recorded; ZSPEC-51–70 approved by author at baseline-policy level; security hardening rules added from the author's audit. Not frozen for compiler implementation. Not frozen for compiler implementation.  
**Source of truth:** Language-author rules and examples in the repository README, reviewed on 2026-12-25.  
**Important:** This document preserves author-defined behavior and records unresolved decisions. It does not invent new Z syntax.

## 1. Language identity

- Language name: **Z**.
- Source file extension: `.z`.
- Example source files: `index.z`, `home.z`, `login.z`, `profile.z`.
- Desktop operating systems should associate `.z` files with Z Studio so opening a source file launches the editor.

## 2. Single-file authoring model

A page's structure, styling and behavior are authored together in one `.z` source file. A project may contain multiple page files, coordinated by `index.z`.

The implementation must not require developers to separately author HTML, CSS and JavaScript for ordinary Z UI pages.

## 3. Target platforms and output goals

The author-defined output goals are:

1. **Web:** generate HTML, CSS and JavaScript output and package the generated site as one ZIP archive.
2. **Android:** generate Kotlin output that can be included in a Gradle Android project.
3. **Preview:** render the current Z source while editing.
4. **Visual parity:** preserve layout, color, radius, typography and spacing as closely as the target platforms allow.

The README describes a single generated Kotlin `.kt` file. Whether that can contain all required runtime behavior without generated resources or Gradle configuration is an implementation constraint to validate. Do not claim pixel-perfect parity until real browser and device screenshot tests pass.

## 4. Language capability layers

Z is intended to provide:

- **High-level UI layer:** UI structure, layout, styling and interaction without manual memory management.
- **Low-level/system layer:** advanced system and hardware operations through a special mode or block.

The syntax and safety model for the low-level mode are not yet specified. No raw memory or unrestricted device access may be implemented until that syntax, platform contract and safety boundary are approved.

## 5. Layout model

### 5.1 Grid concepts

The author-defined design system uses a ratio grid:

- Desktop design ratio: 16 columns × 9 rows.
- Mobile design ratio: 9 columns × 16 rows, with 9 × 20 also contemplated for taller devices.
- Main editor preview: portrait 9:16 mobile canvas.
- Desktop rendering should adapt the grid and its elements to larger screens.

Each element may express:
- Position and grid span.
- Whether it is fixed or movable.
- Whether its content is vertically scrollable, horizontally scrollable or fixed.

### 5.2 Measurement units

Confirmed units named in the draft:
- `px` — pixels.
- `cm` — centimeters.
- `in` — inches.
- Unitless numeric grid values — grid-based dimensions.

Examples:
```z
width: 100px.
height: 5cm.
padding: 1in.
width: 4.
height: 2.
```

### 5.3 File viewport positioning

The draft prefers `margin top:` and `margin bottom:` to reserve areas such as headers and navigation bars. The remaining file viewport should scale to fit the available area.

The exact grid math, responsive breakpoints, overflow behavior and conflict resolution between physical units and grid units remain to be formalized.

## 6. Core syntax characters

The author-defined syntax is based on four special characters:

| Character | Author-defined role |
|---|---|
| `:` | Separates a property from its value. |
| `.` | Terminates a property/value line and encodes element nesting/closing depth. |
| `@` | Reserved special character; not used for canonical element-ID references in this specification. |
| `#` | Tags/references a page file. |

### 6.1 Property and value

**Author clarification (2026-12-25):** Each element's code must be grouped in this order: (1) the main/parent tag establishes its scope; (2) a child element tag begins that child; (3) all properties belonging to that child are written; (4) that same child's JavaScript-like functions/events are written after its properties; then the next sibling child element may begin. In short, for each child: tag → properties → functions/events → next sibling. A child element's functions/events must not be placed before its properties or after the next sibling has begun. Property order remains flexible within the property section: distinct properties do not depend on one another's order, and repeated declarations of the same property still use the last declaration. JavaScript-like behavior is a core, equally important part of Z alongside UI structure and styling; its exact grammar, execution model and interoperability rules remain to be designed with the author.

**Author decision (2026-12-25):** Property declarations within an element may appear in any order. No property depends on another property's position or declaration order; changing their order must not change the meaning or result of the element. This independence does not override the separate last-declaration-wins rule when the exact same property is repeated on the same element.

**Author decision (2026-12-25):** If the same property is declared more than once on the same element, the last declaration in source order wins. Earlier declarations are overridden for that element; this rule does not by itself define inheritance or cross-element styling precedence.

**Author decision (2026-12-25):** Property values may contain spaces and multiple words. Spaces inside a value are part of that value; they do not terminate the statement. The mandatory final `.` still terminates the property statement.

**Author decision (2026-12-25):** Every property statement must end with a period (`.`). The period is mandatory, not optional. A missing terminator is a syntax error and must be reported by the parser; the compiler must not silently insert it.

A property is followed by a colon, a value and a final period.

```z
color: red.
border radius: 10px.
align items: center.
font size: 16px.
```

### 6.2 Dot-depth element structure

An element is written with its name followed by one or more periods. A child element uses fewer periods than its parent. A matching element name and matching number of periods closes the element.

```z
div...
  background: blue.
  padding: 20px.

  h1..
    color: white.
    text: Welcome.
  h1..

  button..
    background: red.
    color: white.
    text: Click here.
  button..
div...
```

**Author decisions (2026-12-25):** Both indented and non-indented source layouts are valid. Indentation and spaces at the start of a line are optional and affect readability only; they do not determine structure. The number of periods is authoritative for nesting. The first occurrence of an element name followed by a given dot count opens that element; the matching subsequent occurrence of the same element name with the same dot count closes it. For example, the first `button..` opens and the next matching `button..` closes. The parser must track nesting and reject mismatched names or dot counts rather than silently repairing them.

Both forms below therefore have the same structure:

```z
// Indentation omitted
 div...
 button..
 text: Login.
 button..
 div...
```

```z
// Indentation used for readability
 div...
   button..
     text: Login.
   button..
 div...
```

(The leading spaces shown in the second example are optional.)

### 6.3 File references

A page file is referenced with `file:#name`.

```z
file:#home.
file:#login.
```

File identifiers have no whitespace between `#` and the identifier.

### 6.4 Element references

**Author decision (2026-12-25):** The canonical element-ID reference form is `element:#identifier`.

```z
id: startbtn.
click: element:#startbtn.
```

The form `@identifier` is not the canonical element-reference syntax and must not be treated as an equivalent alias. Any separate future role for `@` must be specified independently before implementation.

### 6.5 Naming restrictions

The draft prohibits hyphens (`-`) and underscores (`_`) in Z property/tag/identifier naming. Multi-word properties use spaces, for example `border radius`, `align items` and `font size`.

**Author decision (2026-12-25):** Z identifiers are case-sensitive. Names that differ only by letter case are distinct identifiers; for example, `LoginBtn` and `loginbtn` are different IDs. The same exact spelling and case must be used when referencing an identifier.

**Author decision (2026-12-25):** All Z language keywords, element/tag names, property names and identifiers (including IDs and file names) must use English letters/names. Property values and user-facing content may use any language, including Bengali and other Unicode scripts, wherever the value type supports text. Multiple languages may be used together in the same `.z` file without any language restriction; there is no single-language-per-file rule. The compiler, editor, preview and generated targets must preserve supported Unicode text. For example:

```z
text: স্বাগতম.
title: Welcome.
caption: आपका स्वागत है.
label: مرحباً.
color: blue.
id: loginbutton.
```

This rule distinguishes the language's syntax/names from the content displayed by an app. The exact allowed English identifier characters and reserved words remain to be defined.

## 7. Project entry point and navigation

### 7.1 Page-file placement and preview sizing

**Author proposal (2026-12-25; awaiting clarification):** The project entry file may use the following placement/configuration fields for referenced page files:

- `file:` — selects the page file.
- `height:` and `width:` — define the page/file's design dimensions.
- `position:` — defines where the referenced page is placed in the project preview.
- `time:` — defines its display duration.
- `act as:` and `act changer:` — author-proposed directives whose exact meanings and grammar are not yet confirmed.

The proposed default position is `left` when no position is specified.

**Author's scaling/coordinate clarification:** A page's own element coordinates/dimensions (for example, a navigation element with `width: 100`) are interpreted within that page's own design coordinate space. When `index.z` assigns the page to a region of the overall preview/screen (for example, a bottom navigation region occupying 8% of screen height), the page's contents are scaled and laid out within that assigned region. Thus, the page's local width value remains 100 in its own coordinate system; it is not automatically interpreted as 100% of the whole device screen. The index-level allocation determines the preview region and the page is fitted into that region while preserving the intended layout.

This is a conceptual rule only. Exact units, aspect-ratio handling, scaling mode, clipping/overflow, anchors and the syntax/semantics of `act as` and `act changer` still require author confirmation before grammar freeze.

**Author decision (2026-12-25):** For page placement/layout configured through `index.z`, both percentage-based dimensions and fixed dimensions are supported. Percentage values (for example, `width: 100%.` or `height: 8%.`) are relative to the assigned preview/screen region; fixed values (for example, `width: 100px.` or `height: 60px.`) use the stated physical/display unit. This does not change the page-local coordinate/scaling rule above. The exact supported unit list and behavior across differing aspect ratios remain to be formalized.
**Author decision (2026-12-25):** The `time:` behavior must support both timed navigation and timed display/closure: (1) after the configured duration, the project may automatically advance to the next page; and (2) a page/element may be displayed for the configured duration and then close/hide. The exact syntax for selecting these two modes, what happens when no next page exists, and whether the behavior applies to a whole page or an individual element remain to be specified.


**Author confirmation (2026-12-25):** The project's central entry/index file is named exactly `index.z`. It is the designated project entry file; this name is not interchangeable with `index` or another extension. In a multi-page project, `index.z` coordinates the project's page files and navigation.

- Every multi-page project has a central `index.z` file.
- `index.z` coordinates page selection, page display configuration, timing and click navigation.
- `index.z` is a control/entry file, not an ordinary UI page.
- A page can be displayed for a duration using `stay:`.
- Click navigation uses an element reference and opens a page file.

Examples from the draft:

```z
file:#splash.
stay: 5s.

file:#home.
margin top: 60px.
margin bottom: 70px.

click: element:#loginbtn.
open: file:#login.
```


### 7.2 Page role and post-completion transition

**Author decision (2026-12-25):** `act as:` declares the role/responsibility a page or element performs. Example: `input collector and database sender` means the page/element collects user input and sends it to a database.

**Author decision (2026-12-25):** `act changer:` declares what transition/change should happen after the declared `act as:` work has completed. The author's example is to complete the `act as:` work and then load the `home.z` page, referenced as `#home.z`.

Illustrative author example (the exact punctuation, file-reference form and completion criteria still need grammar confirmation):
```z
act as: input collector and database sender.
act changer: complete act as then load #home.z.
```

The runtime must not navigate to the next page until the relevant `act as:` work has completed successfully, unless a separately approved error/timeout/cancellation rule specifies otherwise. The exact definition of completion (including database acknowledgement, validation failures and retry behavior) remains open.

The ordering and scoping rules for navigation directives, repeated file references, default route, back navigation and navigation history remain unresolved.

## 8. Backend and API data exchange

Z uses explicit data-receive and data-transfer blocks:

- `receiving data...` — receive data.
- `sending data...` — send/transfer data.

**Author decision (2026-12-25):** Data receiving and data transfer use three designated attributes:

1. `api service:` — identifies the API/service provider, for example Firebase.
2. `value:` — carries the corresponding value or configuration reference.
3. `format:` — declares the data/file format, for example `.json`, `.mp3`, `.mp4`, `.jpeg` or `.png`.

Illustrative shape (the exact block grammar and value typing remain to be specified):

```z
receiving data...
api service: Firebase.
value: SECURE_CREDENTIAL_REFERENCE.
format: .json.
receiving data...

sending data...
api service: Firebase.
value: SECURE_CREDENTIAL_REFERENCE.
format: .mp4.
sending data...
```

The `value` example above is a placeholder, not a final approved credential-reference syntax. The format attribute describes the data/file format; it does not by itself define transport encoding, MIME negotiation or storage behavior.

### Environment and secret file

**Author decision (2026-12-25):** Environment secrets/configuration are to be kept in a separate environment file named `secrets.z`, rather than written directly into ordinary page source such as `index.z`.

Security and packaging requirements:
- `secrets.z` is a private environment/configuration file and must be excluded from Git commits by default (for example, through the repository's ignore rules).
- It must never be included in a public web ZIP, browser-delivered JavaScript, APK/AAB, or other client-distributed build when it contains private credentials.
- Private service credentials (including Firebase administrative/service-account credentials, service-role keys, OAuth client secrets, signing keys and passwords) must be used only in a trusted backend or secure runtime boundary. A client app cannot safely conceal a secret merely because it came from `secrets.z`.
- Public client configuration may be supplied to a client build only when the provider explicitly documents it as public and its access is protected by provider-side rules.
- The exact syntax for declaring entries in `secrets.z` and referencing them from Z source remains to be approved. Do not invent that grammar.

### Security constraint

Z Studio must distinguish public configuration from private credentials. It must prevent private secrets from being shipped inside source code, web bundles or APK/AAB files. The secure storage and runtime resolution design must respect the environment-file rules above.

### Protocol scope

REST, GraphQL, WebSocket, OAuth/OIDC, webhooks, retries, pagination, streaming and file transfer are platform integration-engine requirements. They are not all fully specified as Z source syntax yet. Each syntax form must be approved before it becomes part of the language grammar.

## 9. Dynamic UI and data binding

- A UI element may start hidden using `display: none.`.
- A receiving-data operation may bind returned data to a target element.
- The UI should display data when valid data becomes available.
- The layout arrangement is explicitly described, for example vertical scroll, horizontal or grid.

The exact binding lifecycle, empty state, loading state, refresh behavior, type checking and error propagation remain to be formalized.

## 10. Error and console behavior

**Author decision (2026-12-25):** A declared `error:` message must be available in both places: the Z Studio/runtime developer console for diagnostics and the app screen for the end user. The console may include structured technical details; the app-facing message is the author-declared readable text. The author/developer chooses the app-screen presentation mechanism (for example, inline message, dialog, toast, or another supported surface); the runtime must honor that choice. The exact configuration syntax and supported presentation options remain open.

**Author decision (2026-12-25):** Z supports an author-declared `error:` tag/statement to specify the human-readable error message for a failed operation. Example:

```z
error: login failed.
```

This declares the error text to report (here, “login failed”). It does not by itself define retry count, fallback navigation, whether the previous page remains visible, or how an error is associated with a particular `work`, `task`, `action` or `act as:` operation; those rules remain open.


The runtime should display clear, human-readable messages. The draft gives these examples:

- `No data found.`
- `Data could not be sent.`
- `Unable to send.`
- `Please write it before send.`
- `Choose the file first.`

The implementation should also preserve a structured diagnostic code and technical detail for developers, while presenting the readable message in the console. Network errors, permission denial, invalid credentials and provider quota limits must not all be collapsed into one misleading message.

## 11. Work, task, action and activity model

**Author decision (2026-12-25):** Z does not use `function` as the name for this author-facing behavior model. It has four distinct concepts:

- `work` — specifies which element is assigned work / what work an element should perform.
- `task` — defines a particular task to be performed.
- `action` — declares how the work proceeds according to its workflow or sequence of steps.
- `activity` — declares the trigger/event format that starts the work, such as `on click` or `on pointer touch`.

These are separate concepts and must not be collapsed into synonyms. Their exact grammar, nesting, parameter passing, execution order, cancellation and error behavior remain open for author approval.

Illustrative vocabulary only; this is not yet a frozen grammar:

```z
work: element:#submitbtn.
task: submit form.
action: validate then send data.
activity: on click.
```

### Device capabilities and permissions

A declared activity/action may request a device capability such as opening the camera. Z's permission system handles the required permission flow when the feature is used. The runtime must:
- Detect whether the capability and hardware are available.
- Ask for the relevant OS permission at the time of use.
- Explain the purpose to the user.
- Handle denied, restricted, revoked and unavailable states.
- Never bypass Android, Windows, iOS, browser or other OS security rules.

A universal permission manifest may describe supported capabilities, but each generated app must request only the permissions it actually needs. A single file cannot grant every permission automatically, and web/Android permission models are not identical.

Earlier illustrative syntax such as `activity: click.` and `action: open camera.` must be treated as historical examples only; the event trigger vocabulary and action grammar must follow the four-concept model above.

The runtime must:
- Detect whether the capability and hardware are available.
- Ask for the relevant OS permission at the time of use.
- Explain the purpose to the user.
- Handle denied, restricted, revoked and unavailable states.
- Never bypass Android, Windows, iOS, browser or other OS security rules.

A universal permission manifest may describe supported capabilities, but each generated app must request only the permissions it actually needs. A single file cannot grant every permission automatically, and web/Android permission models are not identical.

## 12. Features not defined by this draft

**Author decision (2026-12-25):** Z will use native, Z-defined behavior syntax. JavaScript will not be embedded as the author-facing behavior language; developers will not need to write JavaScript to define Z behavior. The compiler/runtime may use JavaScript internally for web output where appropriate, but that is an implementation detail; it must preserve Z's own language semantics. The author has subsequently defined the distinct concepts `work`, `task`, `action` and `activity` (see section 11); do not introduce a `function` keyword as a substitute for them. The function grammar, execution model, data model and standard library must be designed as Z-native features before implementation.

The following must not be guessed by the compiler team:
- Conditional statements and branching syntax.
- Loops and iteration syntax.
- Variables, constants, expressions and operators.
- Exact grammar and execution model for `work`, `task`, `action` and `activity`, including parameters, return values and scope.
- Data types, collections and nullability.
- Imports/modules beyond the page-file reference model.
- Error/exception syntax.
- Low-level memory/system block syntax.
- Async/task syntax beyond the described background-send behavior.
- Component parameter and reusable component syntax.

These are specification gaps, not permission to invent syntax. The author may define them later.

## 13. Decisions required before grammar freeze

| ZSPEC-18 | **Clarified:** Z uses native Z behavior syntax, not embedded JavaScript. The author-facing concepts are `work`, `task`, `action` and `activity`; do not substitute a `function` keyword for these concepts. | Decision recorded 2026-12-25. |
| ZSPEC-19 | **Resolved at concept level:** `work` assigns work to an element; `task` defines a specific task; `action` declares the workflow; `activity` declares the trigger/event (for example, `on click`, `on pointer touch`). Exact grammar and execution semantics remain open. | Decision recorded 2026-12-25. |
| ZSPEC-20 | **Resolved at attribute level:** data receiving/transferring uses `api service`, `value` and `format`. Examples of formats include `.json`, `.mp3`, `.mp4`, `.jpeg` and `.png`. Exact value typing remains open. | Decision recorded 2026-12-25. |
| ZSPEC-21 | **Resolved at file-policy level:** environment secrets/configuration belong in a separate `secrets.z` file. It is private, ignored by version control by default, and must not be shipped in client builds; private credentials must remain in a trusted backend/secure runtime. Entry and reference syntax remain open. | Decision recorded 2026-12-25. |
| ZSPEC-22 | **Confirmed:** the central project entry/index file is named exactly `index.z`; it coordinates the multi-page project. | Decision recorded 2026-12-25. |
| ZSPEC-23 | **Resolved:** `index.z` page layout supports both percentage-based dimensions and fixed dimensions; percentage dimensions are relative to the assigned preview region, while fixed dimensions use the stated unit. | Decision recorded 2026-12-25. |
| ZSPEC-24 | **Resolved:** supported `position` values are `left`, `right`, `top`, `bottom`, `center`, `top left`, `top right`, `bottom left` and `bottom right`; placement applies to a page/element occupying less than the full screen, while full-screen content needs no placement. | Decision recorded 2026-12-25. |
| ZSPEC-25 | **Resolved at capability level:** `time:` supports both automatic advance to the next page after a duration and timed display followed by close/hide. Mode-selection syntax and edge cases remain open. | Decision recorded 2026-12-25. |
| ZSPEC-26 | **Resolved at concept level:** `act as:` declares a page/element role or responsibility (example: input collection and database sending); `act changer:` declares the transition after that work completes (example: then load `#home.z`). Exact grammar and completion/error semantics remain open. | Decision recorded 2026-12-25. |
| ZSPEC-27 | **Resolved at message-declaration level:** an `error:` statement declares the human-readable error message for a failed operation (example: `error: login failed.`). Retry, fallback navigation and error-to-operation binding remain open. | Decision recorded 2026-12-25. |
| ZSPEC-28 | **Resolved:** `error:` messages are presented both in the developer console and on the app screen; exact screen presentation style remains open. | Decision recorded 2026-12-25. |
| ZSPEC-29 | **Resolved:** the developer chooses how an `error:` message appears on the app screen (for example, inline, dialog, toast, or another supported presentation); exact configuration syntax and supported options remain open. | Decision recorded 2026-12-25. |
| ZSPEC-30 | **Resolved at behavior-policy level:** after an error, the developer defines the response, such as stopping the work, retrying, navigating to another page, or proceeding through `act changer:`. Exact policy syntax, retry limits/backoff, and transition/error-binding semantics remain open. | Decision recorded 2026-12-25. |
| ZSPEC-31 | **Resolved at retry-policy level:** the developer may configure either a finite retry count (for example, three attempts) or unlimited retries. Stop/cancel behavior, safety limits for unlimited retries, retry timing/backoff, and the exact configuration syntax remain open. | Decision recorded 2026-12-25. |
| ZSPEC-32 | **Resolved at retry-delay policy level:** the developer may choose fixed delay (the same wait between attempts) or increasing delay (a growing wait such as 2, 4, 8, 16 seconds). Exact delay/backoff configuration syntax, maximum delay and jitter rules remain open. | Decision recorded 2026-12-25. |
| ZSPEC-33 | **Resolved:** the user may cancel an ongoing retry sequence at any time. Cancellation stops the active retry process and prevents subsequent retries; cancellation is a distinct state, not an ordinary operation error. Exact cancellation API/syntax and cleanup semantics remain open. | Decision recorded 2026-12-25. |
| ZSPEC-34 | **Resolved at cancellation-policy level:** after cancellation, the developer chooses the outcome: remain on the current page, navigate to another page, or run a specified action/workflow. Cancellation handling is distinct from ordinary error handling; cancellation does not automatically require an error message. Exact policy syntax and cleanup/rollback semantics remain open. | Decision recorded 2026-12-25. |
| ZSPEC-35 | **Resolved at transfer-cancellation policy level:** the developer chooses how cancellation affects in-flight data operations: stop supported transfers, keep data already sent while stopping remaining work, or request rollback where the provider/service supports it. Z must not claim rollback or undo completed external side effects when the provider cannot guarantee it. Exact policy syntax and per-provider capability reporting remain open. | Decision recorded 2026-12-25. |
| ZSPEC-36 | **Resolved at connectivity-loss policy level:** the developer chooses the behavior when network connectivity is lost during an operation: stop and report an error, wait for connectivity and retry, or use an appropriate offline mode. The policy may combine supported behaviors such as wait, retry and stop. Exact syntax, connectivity detection, offline capability declarations and queue/durability semantics remain open. | Decision recorded 2026-12-25. |
| ZSPEC-37 | **Resolved at offline-submission policy level:** when data is submitted without connectivity, the developer chooses whether to reject it, store it in a local queue for later delivery, or require manual sending. Local queueing requires appropriate device storage, data-protection, durability and user-consent behavior; delivery must not be falsely reported as complete before server acknowledgement. Exact syntax, queue limits, encryption/retention and conflict handling remain open. | Decision recorded 2026-12-25. |
| ZSPEC-38 | **Resolved at queued-delivery policy level:** the developer chooses when locally queued data is sent: automatically when connectivity returns, manually on user request, or according to a configured schedule. Background execution is subject to platform limits, permissions and battery/network policies; exact scheduling syntax and delivery guarantees remain open. | Decision recorded 2026-12-25. |
| ZSPEC-39 | **Resolved at local-queue security policy level:** the developer may choose normal or encrypted local storage, but sensitive data must use encryption. The implementation must use platform-appropriate secure storage/key management and must not treat client-side encryption as protection against a compromised device or app. Exact sensitivity classification, encryption configuration, key lifecycle and retention/deletion syntax remain open. | Decision recorded 2026-12-25. |
| ZSPEC-40 | **Resolved at local-queue retention policy level:** the developer chooses whether queued data is deleted after a configured time, deleted after successful delivery, or retained until manual deletion. Retention must respect applicable platform storage limits and data-protection requirements; exact syntax, expiration behavior while offline, and secure deletion guarantees remain open. | Decision recorded 2026-12-25. |
| ZSPEC-41 | **Resolved at local-queue capacity policy level:** the developer may choose a fixed storage limit (for example, 100 MB) or a dynamic limit based on available device storage. The runtime must enforce safe platform-aware quotas and handle low-storage conditions without silently discarding queued data; exact syntax, minimum free-space reserve and overflow behavior remain open. | Decision recorded 2026-12-25. |
| ZSPEC-42 | **Resolved at queue-overflow policy level:** when the local queue reaches its storage limit, the developer may choose to reject new data, pause queue intake, or request user confirmation before deleting older queued data. The runtime must not silently delete queued data or discard it without the required authorization. Exact syntax, selection of data eligible for deletion and recovery behavior remain open. | Decision recorded 2026-12-25. |
| ZSPEC-43 | **Resolved at queue-ordering policy level:** the developer may choose FIFO (first in, first out), LIFO (last in, first out), or custom priority ordering for queued data. The runtime must preserve required operation dependencies and must not reorder dependent operations in a way that changes their correctness; exact priority syntax, tie-breaking and ordering guarantees remain open. | Decision recorded 2026-12-25. |
| ZSPEC-44 | **Resolved at duplicate-protection policy level:** the developer may enable or disable duplicate checking for eligible operations, but critical operations such as payments must have duplicate protection. Implementations should use stable unique request/operation identifiers and provider-supported idempotency mechanisms where available; a client-generated ID alone cannot guarantee exactly-once processing if the server/provider does not support it. Exact syntax, identifier scope/lifetime and provider capability handling remain open. | Decision recorded 2026-12-25. |
| ZSPEC-45 | **Resolved at response-handling policy level:** the developer may handle success, failure, response data, status codes and custom response behavior. The integration layer should expose a consistent response envelope while preserving provider-specific details where needed; sensitive response fields must be redacted from logs. Exact response schema, status mapping and handler syntax remain open. | Decision recorded 2026-12-25. |
| ZSPEC-46 | **Resolved at response-validation policy level:** the developer may configure validation for data types, required fields, formats, value ranges and custom rules before app use. Validation failures must be distinguishable from transport/server errors, and untrusted response data must not be treated as valid merely because it was received successfully. Exact schema language, coercion rules and validation-error handling syntax remain open. | Decision recorded 2026-12-25. |
| ZSPEC-51 | **Author-approved baseline — data types (approved by author):** define a typed value system covering text/string, number, boolean, date/time, binary/file, object/record, collection/list and explicit nullable/optional values. Type checking occurs before unsafe use; conversions must be explicit unless lossless and unambiguous. Exact type names, literals and declaration syntax remain open. | Author approval recorded 2026-12-25. |
| ZSPEC-52 | **Author-approved baseline — state and values (approved by author):** support mutable variables and immutable constants, with explicit, documented scope (local work/task, element/page and project where needed). State changes are observable only through defined Z operations; secret values are not ordinary client-side variables. Exact keywords, assignment syntax, lifetime and persistence rules remain open. | Author approval recorded 2026-12-25. |
| ZSPEC-53 | **Author-approved baseline — control flow (approved by author):** provide Z-native conditional branching and iteration as core programming capabilities, with explicit conditions, bounded/resource-aware execution and diagnostics for invalid or non-terminating work where detectable. No JavaScript syntax is exposed to Z authors. Exact keywords, expressions, loop forms and cancellation rules remain open. | Author approval recorded 2026-12-25. |
| ZSPEC-54 | **Author-approved baseline — execution model (approved by author):** actions execute in declared order by default; concurrency/parallel execution must be explicitly declared. Asynchronous tasks expose completion, failure and cancellation states; UI work must not be blocked by long-running operations. State shared across concurrent work requires defined synchronization/ownership rules. Exact syntax and scheduling semantics remain open. | Author approval recorded 2026-12-25. |
| ZSPEC-55 | **Author-approved baseline — data binding lifecycle (approved by author):** data-bound UI supports loading, success, empty, validation-failure and error states; refresh/update behavior is explicit, and untrusted data is validated before display/use. Developers may choose binding/update policies where supported. Exact binding syntax, stale-data policy and reactive update semantics remain open. | Author approval recorded 2026-12-25. |
| ZSPEC-56 | **Author-approved baseline — reusable components (approved by author):** support reusable components with declared parameters, typed inputs, optional/default values and isolated internal scope. Component instances must have predictable lifecycle and styling/ID scoping; global ID collisions must be diagnosed. Exact component declaration, invocation and slot syntax remain open. | Author approval recorded 2026-12-25. |
| ZSPEC-57 | **Author-approved baseline — project modules (approved by author):** support explicit project-local file/module imports with deterministic resolution, cycle detection and clear missing/duplicate module diagnostics. Remote code imports are not implicitly trusted and require an explicit secure dependency mechanism. Exact import syntax, package format and versioning remain open. | Author approval recorded 2026-12-25. |
| ZSPEC-58 | **Author-approved baseline — error and result model (approved by author):** operations produce structured success, failure or cancellation outcomes; failures carry stable category/code, readable message and redacted diagnostic context. Error handling is scoped to the relevant work/task/action and cannot convert cancellation into ordinary success. Exact result envelope, propagation and handler syntax remain open. | Author approval recorded 2026-12-25. |
| ZSPEC-59 | **Author-approved baseline — platform capabilities (approved by author):** capability declarations are least-privilege and target-specific; generated apps request only required permissions, check hardware/API availability, handle denial/revocation and provide graceful unsupported-platform behavior. Desktop, web and Android capability differences must be visible in diagnostics. Exact manifest syntax and capability catalogue remain open. | Author approval recorded 2026-12-25. |
| ZSPEC-61 | **Author-approved baseline — expressions and operators (approved by author):** define arithmetic, comparison, logical, text-concatenation and grouping expressions with documented precedence and type rules. Avoid implicit lossy conversions; invalid operations produce compile-time diagnostics where determinable. Exact operator tokens, precedence table and expression grammar remain open. | Author approval recorded 2026-12-25. |
| ZSPEC-62 | **Author-approved baseline — collections and iteration (approved by author):** support ordered lists/arrays and key-value maps/objects, with explicit element/key/value types, safe indexing and documented mutation rules. Iteration must respect collection ordering and runtime resource limits. Exact collection literals, methods and iteration grammar remain open. | Author approval recorded 2026-12-25. |
| ZSPEC-63 | **Author-approved baseline — functions-free reusable work units (approved by author):** retain the distinct `work`, `task`, `action` and `activity` concepts while defining reusable named work/task/action declarations, typed inputs and explicit outputs without introducing `function` as a synonym. Scope, invocation, recursion and return-value grammar remain open. | Author approval recorded 2026-12-25. |
| ZSPEC-64 | **Author-approved baseline — styling and theme system (approved by author):** support scoped styles, reusable themes/tokens, responsive variants and state-based styling while preserving the language's property syntax and source-order rule for repeated identical properties. Define conflict resolution between local style, theme and component defaults explicitly. Exact selectors, inheritance and theme syntax remain open. | Author approval recorded 2026-12-25. |
| ZSPEC-65 | **Author-approved baseline — accessibility and localization (approved by author):** support accessible names/roles, keyboard and assistive-technology behavior, scalable text, right-to-left layout and Unicode content. User-facing values may use multiple languages in the same file; language keywords and identifiers remain English and case-sensitive as already decided. Exact accessibility properties and localization resource syntax remain open. | Author approval recorded 2026-12-25. |
| ZSPEC-66 | **Author-approved baseline — media and file handling (approved by author):** support text, image, audio and video resources with local and URL sources, declared formats, loading/error states, playback controls where applicable, and permission-aware file selection. Validate file type/size and avoid unsafe automatic execution of downloaded content. Exact media properties, supported codecs and upload/download syntax remain open. | Author approval recorded 2026-12-25. |
| ZSPEC-67 | **Author-approved baseline — storage and persistence (approved by author):** distinguish transient UI state, local persistent storage, secure local storage and remote provider storage. Developers select the storage target and retention policy; sensitive values require protected storage and must not be logged. Exact storage API, transaction semantics, migration and synchronization syntax remain open. | Author approval recorded 2026-12-25. |
| ZSPEC-68 | **Author-approved baseline — networking and real-time lifecycle (approved by author):** define connection establishment/close, reconnect, heartbeat, streaming/backpressure, pagination, rate-limit handling and subscription cleanup for supported protocols. Network work must be cancellable and observable, with platform/provider capability differences reported. Exact per-protocol declarations and event grammar remain open. | Author approval recorded 2026-12-25. |
| ZSPEC-69 | **Author-approved baseline — security, privacy and trust boundaries (approved by author):** define least-privilege permissions, input/output validation, safe URL/file handling, origin boundaries, secure transport, secret redaction, consent and data minimization. Untrusted external data/code is never trusted by default; private credentials remain outside client-distributed artifacts. Exact security annotations and policy configuration remain open. | Author approval recorded 2026-12-25. |
| ZSPEC-70 | **Author-approved baseline — diagnostics, debugging and testing (approved by author):** provide source-located diagnostics, severity levels, structured logs with secret redaction, breakpoints/step inspection where supported, unit/integration tests and cross-target conformance tests. Production builds must not expose sensitive debug data. Exact diagnostic codes, test syntax and debugger protocol remain open. | Author approval recorded 2026-12-25. |
| ZSPEC-60 | **Author-approved baseline — compiler, testing and exports (approved by author):** the compiler pipeline should provide lexer, parser, semantic/type analysis, diagnostics, intermediate representation and separate web/Android backends. Builds should be reproducible, source-mapped where practical, testable with conformance fixtures, and fail safely on unsupported syntax. Web output is a ZIP; Android output is a complete Gradle/Kotlin project with a documented APK/AAB build/signing path. Exact IR, compatibility policy and toolchain versions remain open. | Author approval recorded 2026-12-25. |
| ZSPEC-50 | **Resolved at data-transfer protocol policy level (flexible policy):** Z integrations may select provider/device-appropriate protocols including REST over HTTP/HTTPS, WebSocket, GraphQL, gRPC, WebRTC Data Channels, MQTT, Server-Sent Events (SSE), and other explicitly supported protocols. The runtime must declare protocol capabilities and limitations, use secure transport where available/required, and avoid claiming unsupported features. Exact Z syntax, protocol-specific schemas, connection lifecycle, streaming/backpressure and per-platform support remain open. | Decision recorded 2026-12-25. |
| ZSPEC-49 | **Resolved at API-authentication policy level:** integrations may select an authentication method appropriate to the provider, including API keys, OAuth 2.0/2.1, OpenID Connect (OIDC), JWT, Bearer tokens, Basic authentication, HMAC signatures and documented custom authentication schemes. The runtime must follow each provider's documented flow, protect credentials, support secure token handling/refresh/revocation where applicable, and keep private secrets out of client bundles and exported apps. Unsupported or provider-specific methods must be declared rather than assumed. Exact Z syntax, credential-reference format, OAuth redirect/PKCE lifecycle, signing details and per-provider capability declarations remain open. | Decision recorded 2026-12-25. |
| ZSPEC-48 | **Resolved at API-timeout policy level:** the developer may choose Stop, Retry, Wait or a custom action when a request exceeds its configured timeout. The developer may configure the timeout duration and, when retry is selected, the retry limit and applicable delay/backoff policy. The runtime must support cancellation where the platform and transport permit it, distinguish timeout from other failures, and avoid unsafe duplicate side effects by applying the duplicate-protection/idempotency rules for eligible operations. Exact syntax, timeout scope (connection, response, total operation), and interaction with offline/network-loss policies remain open. | Decision recorded 2026-12-25. |
| ZSPEC-47 | **Resolved at validation-failure policy level:** the developer may choose to reject invalid data, substitute a configured default value, retry validation, or run a custom action. The selected behavior must be explicit; defaults must be type-safe and clearly configured, and retrying validation must not silently repeat network requests or mutate data. Exact syntax, retry limits and fallback semantics remain open. | Decision recorded 2026-12-25. |
| ZSPEC-17 | **Partially resolved:** each child follows tag → its properties → its JavaScript-like functions/events → next sibling child. JavaScript-like behavior is a core, equally important language layer. Exact function/event grammar, execution model and interoperability remain open. | Decision recorded 2026-12-25. |
| ZSPEC-16 | **Resolved:** property order is fully flexible; distinct properties do not depend on one another's position. Repeated identical properties still follow last-declaration-wins. | Decision recorded 2026-12-25. |
| ZSPEC-15 | **Resolved:** repeated declarations of the same property on one element use the last declaration in source order. | Decision recorded 2026-12-25. |
| ZSPEC-14 | **Resolved:** property values may contain spaces and multiple words; the mandatory final `.` terminates the statement. | Decision recorded 2026-12-25. |
| ZSPEC-13 | **Resolved:** every property statement must end with a mandatory `.`; missing terminators are syntax errors. | Decision recorded 2026-12-25. |
| ID | Open decision | Why it matters |
|---|---|---|
| ZSPEC-01 | **Resolved:** use `element:#id` as the canonical element-ID reference; `@id` is not an alias. | Decision recorded 2026-12-25. |
| ZSPEC-02 | **Partially resolved:** identifiers are case-sensitive and language names/keywords are English; property values and user-facing text may use any language. Multiple languages may coexist in one `.z` file without restriction. Exact identifier character rules and reserved words remain open. | Decisions recorded 2026-12-25. |
| ZSPEC-03 | **Resolved:** the first matching `tag..` occurrence opens; the next same-name, same-dot-count occurrence closes it, subject to valid nesting. | Decision recorded 2026-12-25. |
| ZSPEC-04 | **Resolved:** indentation is optional and readability-only; dot count alone determines nesting. | Decision recorded 2026-12-25. |
| ZSPEC-05 | **Resolved at layout-capability level (flexible policy):** Z supports configurable grid placement/start/span, fixed and movable positioning, and scrolling. Developers may choose the applicable layout behavior per element/container; invalid or conflicting combinations must produce diagnostics. Exact property names, value grammar, constraints and precedence remain open. | Decision recorded 2026-12-25. |
| ZSPEC-06 | **Resolved at responsive-layout policy level (flexible policy):** Z supports the approved 9×16, 9×20 and 16×9 design grids, with developer-selectable configuration and adaptive behavior based on the target viewport/device. Developers may define breakpoints or equivalent selection rules; unsupported dimensions must fall back predictably and be diagnosable. Exact breakpoint syntax and scaling algorithm remain open. | Decision recorded 2026-12-25. |
| ZSPEC-07 | **Resolved at credential-reference policy level (flexible policy):** private credentials are declared/stored separately in `secrets.z` and referenced by name from project configuration; the runtime resolves them only in an authorized secure context. Developers may select supported secret sources (local secure store, trusted backend or deployment environment). Private secrets must never be bundled into browser code, public exports or client APK/AAB files. Exact reference grammar, secret-source adapters and permissions remain open. | Decision recorded 2026-12-25. |
| ZSPEC-08 | **Resolved at behavior/data-flow policy level (flexible policy):** Z's native `work`, `task`, `action` and `activity` model supports synchronous and asynchronous operations, data receive/send, explicit triggers, workflow sequencing, completion, cancellation and error handling. Developers configure the flow and supported lifecycle policies; no author-facing JavaScript is required. Exact grammar, scheduling/concurrency model, state transitions and parameter typing remain open. | Decision recorded 2026-12-25. |
| ZSPEC-09 | **Resolved at navigation-policy level (flexible policy):** `index.z` is the central entry/controller; developers may configure the initial page, named page navigation, back navigation, history behavior and fallback page. Navigation may be triggered by declared activities/actions or index timing rules. Exact route/reference grammar, history defaults and lifecycle behavior remain open. | Decision recorded 2026-12-25. |
| ZSPEC-10 | **Resolved at low-level capability policy level (flexible but sandboxed):** Z may expose platform-specific low-level/device capabilities through explicitly declared permissions and capability APIs. Developers can select supported capabilities, but operations are restricted by OS permissions, hardware availability, user consent and runtime sandbox policy. No unrestricted memory, filesystem, network or hardware access is implied. Exact syntax, capability catalogue and per-platform allowlists remain open. | Decision recorded 2026-12-25. |
| ZSPEC-11 | **Resolved at diagnostic policy level (flexible policy):** Z distinguishes syntax/compile-time diagnostics, validation failures, application/workflow errors, authentication/authorization failures, network/timeout errors, cancellation and platform/runtime failures. Developers may configure user-facing handling while diagnostics remain available to developers; sensitive values must be redacted. Exact error taxonomy, codes and result-envelope grammar remain open. | Decision recorded 2026-12-25. |
| ZSPEC-12 | **Resolved at Android-export policy level (flexible output):** Android export may generate a complete Kotlin/Gradle project with the resources, manifests, configuration and supporting files required for a real build; it is not restricted to a single `.kt` file. Developers receive a buildable project structure and may export APK/AAB through the supported build pipeline. Exact project template, minimum SDK, signing workflow and output options remain open. | Decision recorded 2026-12-25. |


## 13. Security, trust boundaries and secure compiler rules

The following are mandatory security requirements for the compiler, preview runtime, integrations and every export target. A security failure that could expose credentials, execute untrusted code or cross a project boundary must fail closed.

### 13.1 Secret and credential protection

- Private credentials belong only in the separately managed `secrets.z` environment file or an approved trusted secret provider. They must never be authored as literal values in ordinary `.z` source, `index.z`, UI properties, API payload declarations or client-side configuration.
- The compiler must scan source files, imported project files, generated intermediate representation and build inputs for credential-like literals and known secret patterns. If a likely private credential is found in a client-bound value or source, stop the build with a blocking diagnostic directing the developer to move it to `secrets.z` and use a secure reference.
- Secret scanning is defense-in-depth, not proof that a value is safe. Unknown or ambiguous credential-bearing values must not be silently embedded in client output. Secret references are resolved only by a trusted backend/secure runtime; they are never substituted into browser JavaScript, HTML, source maps, logs, ZIPs or APK/AAB assets.
- `secrets.z` is never a routable page, importable UI module or preview target. It is excluded from Git by default and all client exports. Local development secrets must be permission-restricted and must not be committed.
- Public provider configuration is allowed only when the provider documents it as public. The compiler must not treat a value as public merely because its name looks harmless.

### 13.2 Safe project file references

- A page/module file identifier must match the restricted ASCII pattern `[A-Za-z][A-Za-z0-9]*`; names are case-sensitive. File extensions are supplied by the resolver, not embedded in the identifier.
- Path separators, colons, percent-encoded path separators, dots, `..`, absolute paths, drive prefixes, control characters and traversal sequences are invalid in a file identifier.
- Resolution is confined to the canonical project root. The resolver must normalize paths, reject symlink/path escapes and verify the final resolved file remains inside the project root.
- A `file:#name.` reference can resolve only to an explicitly permitted project page. It cannot open `secrets.z`, arbitrary filesystem paths, hidden environment files or files outside the project. Missing or disallowed references are compile/preview errors, not fallback filesystem reads.

### 13.3 Text and untrusted content safety

- Values intended for display (including `text:`, labels, captions and data-bound text) are always treated as text, never parsed as HTML, JavaScript, CSS or executable markup.
- Web output must use safe text-node/text-content APIs or equivalent context-aware escaping. It must not concatenate untrusted content into executable HTML, script, style, URL or event-handler contexts.
- HTML rendering, rich text, URLs and embedded media require separate explicit safe APIs, strict context-aware sanitization/validation and safe URL schemes. No implicit HTML interpretation is allowed.
- Data received from APIs, files, URLs or users is untrusted by default. Validate it for its declared type and destination context before use. This rule prevents DOM-based and stored/reflected XSS in generated web apps and previews.

### 13.4 Unique element identifiers and component scope

- Within one page/file scope, each explicitly declared element `id:` must be unique. A duplicate exact ID is a blocking compile-time error; the compiler must not select one arbitrarily.
- Reusable component instances receive isolated, deterministic internal ID scopes. Global references may target only IDs explicitly exposed by the component contract; internal IDs must not collide with page IDs or other instances.
- ID lookup must be deterministic and must never silently bind to a hidden or shadow element.

### 13.5 Hidden and non-interactive elements

- Elements hidden by `display: none`, a closed/removed state, or an equivalent non-rendered state cannot receive pointer, keyboard, accessibility activation or programmatic user-input events.
- Hidden elements must not intercept hit testing or overlay visible controls. The runtime must remove them from the interactive/accessibility tree while hidden.
- If an element is disabled, inert or covered by a non-interactive state, activation must be rejected consistently across preview, web and Android targets. Programmatic operations must not bypass authorization or visibility rules.

### 13.6 Retry, rate limits and resource exhaustion

- An author may request an unlimited retry policy only as a logical retry preference; the runtime must always enforce non-bypassable safety ceilings, including per-operation limits, per-service and per-origin rate limits, bounded concurrency, queue limits and an overall retry budget.
- The runtime must apply backoff with jitter where appropriate, respect provider `Retry-After` instructions and use circuit breaking or temporary suspension when repeated failures indicate overload.
- Developers may configure stricter limits, but cannot disable platform/global safety ceilings. A retry loop must be cancellable and must not create unbounded parallel requests.
- Payment and other side-effecting operations must use provider-supported idempotency/deduplication where available. Retries must not blindly repeat non-idempotent operations.

### 13.7 API service and destination allowlists

- Built-in `api service:` integrations must resolve through a compiler/runtime-maintained registry of supported providers and documented capabilities. A provider name alone does not authorize arbitrary destinations.
- Custom endpoints require an explicit custom-endpoint declaration, visible developer warning and appropriate user/deployment approval. Enforce HTTPS where applicable, approved host/origin policies, redirect re-validation and safe DNS/IP checks.
- Block private, loopback, link-local, metadata-service and otherwise prohibited destinations from untrusted endpoint input to prevent SSRF and local-network access. Re-check redirects and resolved addresses; do not rely only on a URL string prefix.
- Provider credentials must be scoped to the minimum required permissions and must not be forwarded to a different origin.

### 13.8 Low-level and device capability safety

- Low-level/system mode is disabled by default. A developer must explicitly enable it in the project configuration before the compiler may parse, analyze or compile any low-level block. When disabled, the compiler must not execute, evaluate, preview or silently ignore that code; it must report that low-level mode is disabled and stop the affected build.
- Low-level mode does not grant unrestricted system access. Direct memory addresses, raw pointers, arbitrary memory reads/writes, memory mapping, executable memory, kernel access, privilege escalation, process injection, cross-application data access and bypassing OS security controls are prohibited, even if a developer requests permission.
- Device access is capability-based and granular. Camera, microphone, photos/media, file selection, location, Bluetooth, network discovery and each sensor/device class require separate capability declarations and separate platform permission/consent checks. Granting one capability must never implicitly grant another.
- The compiler/runtime may use only capabilities in the explicitly approved, versioned capability catalogue. Unknown, misspelled, unsupported or unapproved capabilities are blocking build errors, not warnings. No wildcard or implicit "all capabilities" grant is permitted.
- Every capability must declare its purpose, target platform, required OS permission(s), user-consent requirement, data scope and lifecycle. Runtime access must be checked at the moment of use; denial, revocation, missing hardware and unsupported platform behavior must be handled safely.
- Web export must reject any project containing executable low-level code or a capability unavailable to the browser target. It must emit a blocking, source-located diagnostic explaining that the capability cannot be exported to Web. It must never silently strip the code or pretend the feature works.
- Android export must map each requested capability to the corresponding real Android manifest permission and runtime permission/consent flow where Android requires it. Z cannot manufacture, bypass or auto-grant Android permissions. The app must check permission state before use and handle denial, one-time grants, revocation and API-level differences.
- The compiler must produce a low-level capability inventory for every build, listing each source file and source location, capability name, target platform, permission mapping and whether the capability is used. This inventory must be visible in build output and included as a machine-readable build artifact. Hidden, dynamically constructed or unresolved capability requests must fail the build.
- All low-level operations must go through documented, typed, least-privilege capability APIs with OS sandbox enforcement and user consent where required. The preview runtime must be more restrictive than the host OS and must never grant project code direct access to host secrets or arbitrary host files.
- Unsupported or unapproved low-level syntax must fail compilation. No unsafe escape hatch may be inferred from an unfinished mode declaration. Any future capability addition requires a separate author-approved specification, security review, platform mapping and conformance tests.

### 13.9 Security diagnostics and release gate

- Security diagnostics must identify the file and source location, use stable error codes and explain the corrective action without printing the secret value.
- Release builds must fail on unresolved secret leaks, path traversal, duplicate IDs, unsafe executable content, unapproved API destinations or unsupported low-level operations.
- The compiler must apply equivalent security guarantees to preview, web export and Android export. A rule may be stricter on a target, but no target may silently weaken it.
- Security tests must include malicious file references, duplicate IDs, HTML/script injection payloads, hidden-element click interception, retry floods, redirect/SSRF attempts and secret leakage checks across generated ZIP/APK/AAB artifacts.

## 14. Compiler implementation gate

The compiler may begin with a lexer and parser only after the author-approved grammar decisions above are recorded. Until then:
- Preserve the original README as the author's historical draft.
- Use this document as a normalized working draft, not a frozen language standard.
- Build tests only from unambiguous approved examples.
- Reject unsupported syntax with explicit diagnostics.
- Never silently accept syntax that has not been specified.
