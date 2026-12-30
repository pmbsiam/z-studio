const assert = require("node:assert/strict");
const fs = require("node:fs/promises");
const os = require("node:os");
const path = require("node:path");
const { spawnSync } = require("node:child_process");
const { loadZProject } = require("../.test-dist/compiler/project-resolver.js");
const { generateZAndroidProject } = require("../.test-dist/compiler/backends/android.js");

async function main() {
  const root = await fs.mkdtemp(path.join(os.tmpdir(), "z-android-gradle-smoke-"));
  try {
    await fs.writeFile(path.join(root, "index.z"), `file:#home.
div...
  h1..
    text: "Android build smoke test".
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
    text: "Native page loaded".
  text..
div...
`);
    const project = await loadZProject(root);
    assert.equal(project.ok, true, project.diagnostics.map(x => x.message).join("\n"));
    const generated = generateZAndroidProject(project, "com.pmbsiam.zbuildsmoke");
    assert.ok(generated.files.size > 0, generated.diagnostics.join("\n"));
    for (const [name, value] of generated.files) {
      const target = path.resolve(root, ...name.split("/"));
      const relative = path.relative(root, target);
      assert.ok(relative && !relative.startsWith("..") && !path.isAbsolute(relative), "Unsafe generated path: " + name);
      await fs.mkdir(path.dirname(target), { recursive: true });
      await fs.writeFile(target, value, { mode: name === "gradlew" ? 0o700 : 0o600 });
    }
    const wrapperJar = path.resolve(__dirname, "..", "resources", "gradle-wrapper.jar");
    const wrapperTarget = path.join(root, "gradle", "wrapper", "gradle-wrapper.jar");
    await fs.mkdir(path.dirname(wrapperTarget), { recursive: true });
    await fs.copyFile(wrapperJar, wrapperTarget);
    await fs.chmod(path.join(root, "gradlew"), 0o700);
    const run = spawnSync(path.join(root, "gradlew"), ["assembleDebug", "bundleDebug", "--no-daemon"], {
      cwd: root,
      encoding: "utf8",
      timeout: 20 * 60 * 1000,
      maxBuffer: 20 * 1024 * 1024,
      env: { ...process.env, ANDROID_HOME: process.env.ANDROID_HOME || process.env.ANDROID_SDK_ROOT }
    });
    const log = (run.stdout || "") + "\n" + (run.stderr || "");
    if (run.error) throw run.error;
    assert.equal(run.status, 0, "Gradle assembleDebug failed:\n" + log.slice(-12000));
    const apk = path.join(root, "app", "build", "outputs", "apk", "debug", "app-debug.apk");
    const info = await fs.stat(apk);
    assert.ok(info.isFile() && info.size > 0, "Gradle produced no APK.");
    const aab = path.join(root, "app", "build", "outputs", "bundle", "debug", "app-debug.aab");
    const bundleInfo = await fs.stat(aab);
    assert.ok(bundleInfo.isFile() && bundleInfo.size > 0, "Gradle produced no Android App Bundle.");
    if (process.env.ANDROID_AAB_ARTIFACT_PATH) {
      const artifactPath = path.resolve(process.env.ANDROID_AAB_ARTIFACT_PATH);
      await fs.mkdir(path.dirname(artifactPath), { recursive: true });
      await fs.copyFile(aab, artifactPath);
      const artifactInfo = await fs.stat(artifactPath);
      assert.ok(artifactInfo.isFile() && artifactInfo.size === bundleInfo.size, "AAB artifact copy failed verification.");
      process.stdout.write("Android AAB artifact copied to " + artifactPath + "\\n");
    }
    if (process.env.ANDROID_APK_ARTIFACT_PATH) {
      const artifactPath = path.resolve(process.env.ANDROID_APK_ARTIFACT_PATH);
      await fs.mkdir(path.dirname(artifactPath), { recursive: true });
      await fs.copyFile(apk, artifactPath);
      const artifactInfo = await fs.stat(artifactPath);
      assert.ok(artifactInfo.isFile() && artifactInfo.size === info.size, "APK artifact copy failed verification.");
      process.stdout.write("Android APK artifact copied to " + artifactPath + "\\n");
    }
    process.stdout.write("Android Gradle smoke build passed; APK bytes: " + info.size + ", AAB bytes: " + bundleInfo.size + "\\n");
  } finally {
    await fs.rm(root, { recursive: true, force: true });
  }
}
main().catch(error => { process.stderr.write((error && error.stack) || String(error)); process.exitCode = 1; });
