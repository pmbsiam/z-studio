const assert = require("node:assert/strict");
const { describe, it } = require("node:test");
const fs = require("node:fs/promises");
const os = require("node:os");
const path = require("node:path");
const { compileZProject } = require("../.test-dist/compiler/project-compiler.js");
const { generateZIOSProject } = require("../.test-dist/compiler/backends/ios.js");

describe("native SwiftUI iOS backend", () => {
  it("generates a real XcodeGen project from a valid multi-page Z project", async () => {
    const root = await fs.mkdtemp(path.join(os.tmpdir(), "z-ios-backend-"));
    try {
      await fs.writeFile(path.join(root, "index.z"), `div...
  h1..
    text: "iOS build smoke".
  h1..
  button..
    id: openHome.
    text: "Open home".
  button..
div...
work: element:#openHome task:#goHome.
task: #goHome action:#goHomeFlow.
action: #goHomeFlow set state opened true.
action: #goHomeFlow navigate #home.
activity: element:#openHome on click task:#goHome.
`);
      await fs.writeFile(path.join(root, "home.z"), `div...
  text..
    text: "Native SwiftUI page".
  text..
div...
`);
      const compiled = await compileZProject(root);
      assert.equal(compiled.ok, true, compiled.diagnostics.map(x => x.message).join("\n"));
      const generated = generateZIOSProject(compiled);
      assert.equal(generated.ok, true, generated.diagnostics.join("\n"));
      assert.ok(generated.files.has("project.yml"));
      assert.ok(generated.files.has("Sources/ZApp.swift"));
      assert.match(generated.files.get("Sources/ZApp.swift"), /import SwiftUI/);
      assert.match(generated.files.get("Sources/ZApp.swift"), /NavigationStack/);
      assert.match(generated.files.get("README.md"), /native SwiftUI app project/);
    } finally {
      await fs.rm(root, { recursive: true, force: true });
    }
  });
});
