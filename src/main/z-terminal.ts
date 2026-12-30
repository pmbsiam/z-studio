import { spawn } from "node:child_process";
import { realpath } from "node:fs/promises";

export type ZTerminalResult = {
  command: string;
  cwd: string;
  exitCode: number | null;
  signal: NodeJS.Signals | null;
  output: string;
  durationMs: number;
  timedOut: boolean;
  truncated: boolean;
};

const MAX_COMMAND_CHARS = 8192;
const MAX_OUTPUT_CHARS = 200_000;
const ALLOWED_ENV = new Set([
  "PATH", "HOME", "USER", "USERNAME", "USERPROFILE", "SYSTEMROOT", "WINDIR",
  "TEMP", "TMP", "COMSPEC", "PATHEXT", "LANG", "LC_ALL", "LC_CTYPE", "TERM",
  "SHELL", "APPDATA", "LOCALAPPDATA", "PROGRAMFILES", "PROGRAMFILES(X86)",
  "SYSTEMDRIVE", "HOMEDRIVE", "HOMEPATH"
]);

function terminalEnvironment(source: NodeJS.ProcessEnv): NodeJS.ProcessEnv {
  const result: NodeJS.ProcessEnv = {};
  for (const [key, value] of Object.entries(source)) {
    if (value !== undefined && ALLOWED_ENV.has(key.toUpperCase())) result[key] = value;
  }
  return result;
}

/** Run an explicitly submitted host-shell command from the opened project directory. */
export async function runZTerminalCommand(
  command: string,
  projectDirectory: string,
  platform: NodeJS.Platform = process.platform,
  env: NodeJS.ProcessEnv = process.env
): Promise<ZTerminalResult> {
  if (typeof command !== "string" || !command.trim() || command.length > MAX_COMMAND_CHARS) {
    throw new Error("Terminal command must contain 1–8192 characters.");
  }
  const cwd = await realpath(projectDirectory);
  const started = Date.now();
  const child = spawn(command, {
    cwd,
    shell: true,
    windowsHide: true,
    env: terminalEnvironment(env),
    stdio: ["ignore", "pipe", "pipe"]
  });
  let output = "";
  let truncated = false;
  let timedOut = false;
  const append = (chunk: Buffer | string) => {
    const text = chunk.toString();
    if (output.length < MAX_OUTPUT_CHARS) output += text.slice(0, MAX_OUTPUT_CHARS - output.length);
    if (text.length > MAX_OUTPUT_CHARS - (output.length - Math.min(text.length, output.length))) {
      truncated = true;
      child.kill();
    }
  };
  child.stdout.on("data", append);
  child.stderr.on("data", append);
  const timer = setTimeout(() => {
    timedOut = true;
    child.kill();
  }, 120_000);
  return await new Promise((resolve, reject) => {
    child.once("error", error => {
      clearTimeout(timer);
      reject(new Error("Could not start the host terminal command: " + error.message));
    });
    child.once("close", (exitCode, signal) => {
      clearTimeout(timer);
      if (truncated) output += "\n[Output truncated at 200,000 characters.]";
      if (timedOut) output += "\n[Command stopped after the 120-second safety limit.]";
      resolve({
        command,
        cwd,
        exitCode,
        signal,
        output,
        durationMs: Date.now() - started,
        timedOut,
        truncated
      });
    });
  });
}
