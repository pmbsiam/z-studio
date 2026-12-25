# Z Language — Structural Grammar v0.1

**Status:** Implemented subset, not a frozen complete language grammar. This document describes only the syntax currently recognized by the first lexer/parser. It does not approve new language features or define the unfinished runtime.

## 1. Source model

- Source files use the `.z` extension.
- Source is processed as Unicode text, one physical line at a time.
- Blank lines are ignored.
- A line whose first non-whitespace characters are `//` is a comment.
- Indentation is optional and does not determine element nesting.

## 2. Recognized line forms

The current lexer recognizes three forms:

1. An element/block tag, such as `div...`, `button..`, `h1..`, `receiving data...` or `sending data...`.
2. A property declaration, such as `color: red.`, `border radius: 10px.` or `text: স্বাগতম.`.
3. An invalid line, which produces a source-located diagnostic.

The recognized structural subset can be summarized as:

```text
Source          := Line*
Line            := Blank | Comment | ElementTag | Property | Invalid
Comment         := "//" Text
ElementTag      := ElementName Dot+
Property        := PropertyName ":" OptionalSpace Value "."
ElementName     := EnglishIdentifier | "receiving data" | "sending data"
EnglishIdentifier := EnglishLetter (EnglishLetter | Digit)*
PropertyName    := EnglishLetter (EnglishLetter | Space)*
Dot             := "."
```

This is a line-level description, not a promise that every possible value or future block form is already supported.

## 3. Element nesting and closing

- The first occurrence of an element name with a dot count opens that element.
- A matching occurrence with the same exact name and dot count closes the currently open element.
- A child element must use fewer dots than its parent.
- Names and dot counts must match exactly when closing.
- A mismatched closing name, invalid nesting depth or unclosed element is a blocking error.
- The parser does not repair malformed nesting or silently insert a closing tag.

Example:

```z
div...
  button..
    text: Login.
  button..
div...
```

## 4. Properties and values

- A property uses `property name: value.`.
- Every property must end with a final period. Missing periods are errors.
- The property name uses English letters and spaces; hyphens and underscores are not accepted.
- Property names and identifiers are case-sensitive.
- Values may contain spaces and Unicode text.
- The final period terminates the property. Internal periods are retained as part of the value when the line has a later final terminator.
- Repeated declarations are retained in source order in the AST. The approved semantic rule is last declaration wins for the same property on the same element.
- Distinct property declarations are intended to be order-independent.

## 5. Identifiers and file references

- IDs currently accept an English letter followed by English letters or digits.
- IDs are case-sensitive and duplicate exact IDs within one parsed file are errors.
- The canonical reference form is `element:#identifier`; the parser checks references against IDs in the same file using exact case.
- `@identifier` is not an alias for an element reference and is rejected in the supported `click`/`target` reference positions.
- The restricted file reference form is `file:#name.`.
- The file identifier cannot contain path separators, periods, drive prefixes, traversal sequences or other filesystem path syntax.
- The compiler project resolver loads reachable `.z` pages from the selected project root, enforces file-count/depth/size limits, rejects symlink pages and exact-case mismatches, and refuses `secrets.z` imports. It does not accept source-controlled filesystem paths.

## 6. Diagnostics currently emitted

| Code | Meaning |
|---|---|
| `Z1001` | Invalid Z statement |
| `Z1002` | Invalid property statement or missing final period |
| `Z2001` | Mismatched closing tag |
| `Z2002` | Child dot-depth is invalid |
| `Z2003` | Invalid element ID |
| `Z2004` | Duplicate ID in the file |
| `Z2005` | Invalid or unsafe file reference |
| `Z2006` | Unclosed element |
| `Z2007` | Possible hard-coded credential |
| `Z2008` | Unknown element reference |
| `Z2009` | Malformed element reference |
| `Z2010` | Non-canonical `@` element reference |
| `Z3001` | Invalid semantic element ID |
| `Z3002` | Duplicate semantic element ID |
| `Z3003` | Invalid width/height value |
| `Z3004` | Unsupported position value |
| `Z3005` | Invalid page reference |
| `Z3006` | Empty role/transition/error declaration |
| `Z3007` | Element ID declared outside an element |
| `Z3008` | Unsupported or unsafe act-changer declaration |
| `Z3010` | Project import depth limit exceeded |
| `Z3011` | Project file-count limit exceeded |
| `Z3012` | Attempt to import secrets.z |
| `Z3013` | Project page could not be resolved |
| `Z4001` | Behavior runtime concurrency limit reached |
| `Z4002` | Behavior runtime execution failed |

Each diagnostic includes a file, line, column and offset. Credential diagnostics deliberately do not include the suspected secret value.

## 7. Approved role and page-transition values

The semantic pass recognizes the existing author-defined properties:
- `act as: input collector and database sender.` — records a bounded role description for the page or element scope.
- `act changer: complete act as then load #home.z.` — declares a page destination to be resolved as `home.z`. The transition is scheduled only after its associated task completes successfully in the behavior runtime.

The role description is metadata; it does not itself connect to a database or grant a capability. The v0.1 behavior lowering associates an element-scoped `act changer` with the task assigned to that same element by `work`. Unsupported or unbound act-changer forms are blocking lowering errors.

## 8. Behavior declaration grammar v0.1

Behavior declarations are top-level properties except `act changer`, which belongs inside the element whose task should navigate after success. Names and references are case-sensitive. Declarations may appear in any order; repeated `action` declarations append steps in source order.

```z
// Bind one element to one task
work: element:#loginbtn task:#loginTask.

// Connect a task to an action
task: #loginTask action:#loginAction.

// Ordered steps for an action (repeat the property for more steps)
action: #loginAction set state loggedIn true.
action: #loginAction wait 250.
action: #loginAction navigate #home.
action: #loginAction call capability saveRecord input {"record":"profile"}.\naction: #loginAction call capability supabaseQuery input {"operation":"select","table":"profiles","columns":["id","display_name"],"limit":20}.

// Attach an approved event trigger to the same work binding
activity: element:#loginbtn on click task:#loginTask.
activity: element:#loginbtn on pointer touch task:#loginTask.

// Inside the element block: run this transition only after its work task succeeds
button..
  id: loginbtn.
  act as: input collector and database sender.
  act changer: complete act as then load #home.z.
button..
```

Rules:
- `work` has exactly one element reference and one task name; an element may have one work binding.
- `task` maps one task name to one action name.
- `action` step forms are `#action set state key scalar`, `#action navigate #page`, `#action wait milliseconds`, and `#action call capability capabilityName input JSON`. Scalars are `true`, `false`, `null`, finite numbers, or JSON double-quoted strings. Capability input must be valid JSON.
- `activity` supports only `on click` and `on pointer touch`; it must invoke the task assigned to that same element by `work`.
- `act changer` must be inside an element with an ID and a valid `work` binding. It runs only after that task completes successfully.
- Navigation targets are static project page identifiers and are resolved by the secure project resolver. `secrets.z` is prohibited.
- The runtime executes typed steps only. `call capability` requires an explicitly registered trusted host adapter. The desktop host registers `clipboardWriteText` and `supabaseQuery`. The clipboard adapter accepts `{ "text": "..." }` (maximum 100 KiB). The Supabase adapter supports bounded `select`, `insert`, `update`, and `delete` operations using a publishable/anon key plus an optional authenticated-user access token from encrypted `secrets.z`; updates and deletes require explicit filters. It rejects service-role keys, arbitrary hosts, redirects, unsafe table/column names, oversized payloads and unbounded responses. No database action bypasses Supabase grants or RLS.
- No conditional statements, loops, arbitrary expressions, JavaScript, HTML execution, or dynamic code loading are defined by this behavior grammar.

Compiler lowering emits `ZBehaviorProgram` IR and rejects unresolved names, duplicate bindings, unsupported triggers, malformed steps, or unbound transitions. The preview dispatches click and touch events to this runtime. Explorer supports creating, renaming and deleting non-entry `.z` pages within the selected project root; `index.z` and `secrets.z` are reserved from those actions. The Secrets panel stores values only through Electron main-process IPC; `secrets.z` is an OS-encrypted envelope and is never loaded into the source editor or returned to the renderer.

## 9. Explicitly not defined by this grammar

This grammar does not define conditional statements, loops, general expressions, variable declarations, API transport blocks, storage systems, component parameters, style inheritance, or automatic platform capabilities. External platform capabilities require explicitly registered trusted adapters. Unsupported syntax must produce a diagnostic rather than execute as JavaScript or HTML.
