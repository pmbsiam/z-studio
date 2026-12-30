const assert = require("node:assert/strict");
const path = require("node:path");
const { pathToFileURL } = require("node:url");
const { _electron: electron } = require("playwright");

async function main() {
  const root = path.resolve(__dirname, "..");
  // The smoke test runs an unpackaged Electron process against the already-built
  // local renderer. Set the same trusted file URL that the packaged app loads;
  // otherwise the main process correctly rejects privileged IPC from an
  // unconfigured development renderer and toolbar actions cannot complete.
  const rendererUrl = pathToFileURL(path.join(root, "out", "renderer", "index.html")).href;
  const app = await electron.launch({
    args: [root],
    executablePath: require("electron"),
    env: {
      ...process.env,
      ELECTRON_DISABLE_SECURITY_WARNINGS: "1",
      ELECTRON_RENDERER_URL: rendererUrl
    },
    timeout: 60_000
  });
  try {
    const page = await app.firstWindow();
    page.setDefaultTimeout(20_000);
    const remoteEditorRequests = [];
    page.on("request", request => {
      if (/^https?:/.test(request.url())) remoteEditorRequests.push(request.url());
    });
    await page.waitForLoadState("domcontentloaded");
    await page.getByText("Z Studio", { exact: true }).first().waitFor();
    await page.locator(".monaco-editor .view-lines").waitFor({ state: "visible", timeout: 45_000 });
    assert.equal(await page.evaluate(() => Boolean(window.zStudio)), true, "Preload bridge did not initialize.");

    // Exercise real pointer hit-testing on the toolbar at common Windows window sizes.
    await app.evaluate(({ BrowserWindow }) => BrowserWindow.getAllWindows()[0].setSize(1180, 820));
    await page.getByRole("button", { name: /^New$/ }).click();
    await page.getByText("New Z file", { exact: true }).waitFor();

    // Verify the editor receives input at its actual screen coordinates.
    const editor = page.locator(".monaco-editor");
    await editor.click({ position: { x: 140, y: 90 } });
    await page.keyboard.type("Z_STUDIO_WINDOWS_HIT_TEST");
    await page.getByText("Z_STUDIO_WINDOWS_HIT_TEST", { exact: false }).waitFor();

    // Collapse and reopen the output panel; the second click must hit the same control.
    await page.locator(".console-tab").filter({ hasText: "OUTPUT" }).click();
    const consoleToggle = page.locator(".console-head > button");
    await consoleToggle.click();
    await consoleToggle.click();
    await page.locator(".console-body").waitFor({ state: "visible" });

    assert.deepEqual(remoteEditorRequests, [], "Packaged editor attempted to fetch remote assets.");
    process.stdout.write("Windows Electron UI smoke passed: local Monaco, preload bridge, toolbar hit-testing, editor typing and output panel.\\n");
  } finally {
    await app.close();
  }
}
main().catch(error => { process.stderr.write((error && error.stack) || String(error)); process.exitCode = 1; });
