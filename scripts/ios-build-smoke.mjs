import { mkdtemp, mkdir, writeFile, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { compileZProject } from "../.test-dist/compiler/project-compiler.js";
import { generateZIOSProject } from "../.test-dist/compiler/backends/ios.js";

const root = await mkdtemp(join(tmpdir(), "z-ios-build-"));
const output = join(process.cwd(), "artifacts", "ios");
try {
  await mkdir(root, { recursive: true });
  await mkdir(output, { recursive: true });
  await writeFile(join(root, "index.z"), `div...
  h1..
    text: "Native SwiftUI smoke test".
  h1..
  button..
    id: start.
    text: "Start".
  button..
div...
work: element:#start task:#startTask.
task: #startTask action:#startFlow.
action: #startFlow set state started true.
activity: element:#start on click task:#startTask.
`);
  const compiled = await compileZProject(root);
  if (!compiled.ok) throw new Error(compiled.diagnostics.map(x => x.code + ": " + x.message).join("\\n"));
  const generated = generateZIOSProject(compiled);
  if (!generated.ok) throw new Error(generated.diagnostics.join("\\n"));
  for (const [path, bytes] of generated.files) {
    const destination = join(output, path);
    await mkdir(join(destination, ".."), { recursive: true });
    await writeFile(destination, typeof bytes === "string" ? bytes : bytes);
  }
  await mkdir(join(output, "Resources"), { recursive: true });
  process.stdout.write("Generated native SwiftUI project at artifacts/ios.\\n");
} finally {
  await rm(root, { recursive: true, force: true });
}
