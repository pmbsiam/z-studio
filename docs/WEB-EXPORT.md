# Web export backend

The host API `exportZProjectWebFromDirectory(projectDirectory, options, entry)` resolves and compiles every reachable Z page, performs semantic linking and behavior lowering, then emits one HTML file per page plus a shared browser runtime and stylesheet. Blocking diagnostics prevent output.

Host-selected assets are supplied as `{page, elementId, sourcePath, outputPath}`. No new Z asset grammar is inferred. Source paths must remain inside the project root; symlinks, traversal, duplicate outputs and assets over 16 MiB each / 64 MiB total are rejected.

The runtime executes only the current typed behavior IR: state updates, bounded waits, click/pointer-touch dispatch and navigation to compiled pages. Capability-dependent behavior is rejected (`ZWEB2001`) because a static site has no trusted native permission broker. It does not fake successful provider or hardware access.

HTML text is escaped and the pages use a restrictive CSP with same-origin script/style only, no inline script/style, network connections, frames, objects or form submissions. `createZWebZip` produces a deterministic in-process ZIP. `npm test` runs compiler/security tests and a real Chromium navigation test; CI installs Chromium before the suite.