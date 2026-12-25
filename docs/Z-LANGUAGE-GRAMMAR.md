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
| `Z3007` | Element ID declared outside an element |\n| `Z3008` | Unsupported or unsafe act-changer declaration |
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

The role description is metadata; it does not itself connect to a database or grant a capability. The compiler still needs the future approved work/task/action/activity grammar to associate a page transition with the correct executable task. Unsupported act-changer forms are blocking semantic errors.

## 8. Explicitly not defined by this grammar

This structural grammar does not yet define expressions, conditions, loops, variable declarations, data types, work/task/action/activity source syntax, event-handler syntax, API transport blocks, storage, component parameters, style inheritance, or platform capabilities. The initial behavior runtime is an internal typed execution API, not a new author-facing Z syntax; its program must be produced by a future approved compiler stage. Those features must not be guessed from this subset. Unsupported syntax should produce a diagnostic rather than execute as JavaScript or HTML.
