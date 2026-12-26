import type { ZCompiledProject } from "../project-compiler";
import type { ZElement, ZProperty } from "../types";
import { lowerZBehavior } from "../behavior-lowering";

export type ZIOSAssetBinding = {
  page: string;
  elementId: string;
  resourceName: string;
  bytes: Uint8Array;
};
export type ZIOSProject = {
  files: Map<string, string | Uint8Array>;
  diagnostics: string[];
  ok: boolean;
};

const IDENTIFIER = /^[A-Za-z][A-Za-z0-9]*$/;
const RESOURCE = /^[A-Za-z][A-Za-z0-9_-]{0,63}$/;
const EXTENSION = /\.(png|jpe?g|gif|webp|mp4|mov|m4v|mp3|m4a|wav|aac|caf)$/i;
const MAX_ASSET = 32 * 1024 * 1024;
const MAX_TOTAL = 128 * 1024 * 1024;
const q = (value: string): string => JSON.stringify(value).replace(/\\u2028|\\u2029/g, "");
const value = (property?: ZProperty): string => {
  const raw = property?.value.trim() ?? "";
  return raw.length > 1 && ((raw.startsWith('"') && raw.endsWith('"')) || (raw.startsWith("'") && raw.endsWith("'")))
    ? raw.slice(1, -1) : raw;
};
const props = (element: ZElement): Map<string, ZProperty> => new Map(element.properties.map(p => [p.name, p]));
const safeColor = (raw: string): string | undefined => {
  const named: Record<string, string> = {
    black: "000000", white: "FFFFFF", red: "FF0000", green: "008000", blue: "0000FF",
    yellow: "FFFF00", gray: "808080", grey: "808080", orange: "FFA500", purple: "800080",
    navy: "000080", teal: "008080", transparent: "000000"
  };
  if (named[raw.toLowerCase()]) return named[raw.toLowerCase()];
  const hex = /^#([0-9a-f]{3}|[0-9a-f]{6})$/i.exec(raw);
  if (!hex) return undefined;
  return hex[1].length === 3 ? [...hex[1]].map(x => x + x).join("").toUpperCase() : hex[1].toUpperCase();
};
const dimension = (raw: string): number | undefined => {
  const match = /^(\d+(?:\.\d+)?)(?:px|pt|dp|sp)?$/.exec(raw.trim());
  if (!match) return undefined;
  const n = Number(match[1]);
  return Number.isFinite(n) && n >= 0 && n <= 10000 ? n : undefined;
};

type Media = { resourceName: string; ext: string };
function renderElement(
  element: ZElement,
  page: string,
  activities: Map<string, string>,
  media: Map<string, Media>,
  diagnostics: string[]
): string {
  const p = props(element), tag = element.name.toLowerCase(), id = value(p.get("id"));
  const text = value(p.get("text")) || value(p.get("value"));
  const children = element.children.map(child => renderElement(child, page, activities, media, diagnostics)).join("\n");
  let result: string;
  if (tag === "text" || ["h1", "h2", "h3", "p", "label", "span"].includes(tag)) {
    result = `Text(${q(text)})`;
    const size = dimension(value(p.get("font size")));
    if (size !== undefined) result += `.font(.system(size: ${size}))`;
  } else if (tag === "button") {
    const task = activities.get(id);
    result = `Button(${q(text || "Button")}) { ${task ? `Task { await runZTask(${q(task)}) }` : ""} }`;
    if (children) result = `VStack(alignment: .leading, spacing: 8) { ${result}; ${children} }`;
  } else if (tag === "input") {
    const key = "input_" + (id || "field");
    result = `TextField(${q(value(p.get("placeholder")) || text)}, text: Binding(get: { zState[${q(key)}] ?? "" }, set: { zState[${q(key)}] = $0 }))`;
    result += ".textFieldStyle(.roundedBorder)";
  } else if (tag === "image" || tag === "video" || tag === "audio") {
    const asset = media.get(page + "#" + id);
    if (!asset) {
      diagnostics.push(`ZIOS1001: ${page}#${id || element.name} has no bundled local media asset.`);
      return "EmptyView()";
    }
    if (tag === "image") {
      result = `if let path = Bundle.main.path(forResource: ${q(asset.resourceName)}, ofType: ${q(asset.ext)}), let image = UIImage(contentsOfFile: path) { Image(uiImage: image).resizable().scaledToFit() } else { Text("Image asset unavailable") }`;
    } else if (tag === "video") {
      result = `if let path = Bundle.main.path(forResource: ${q(asset.resourceName)}, ofType: ${q(asset.ext)}) { VideoPlayer(player: AVPlayer(url: URL(fileURLWithPath: path))).frame(minHeight: 180) } else { Text("Video asset unavailable") }`;
    } else {
      result = `ZAudioPlayer(resource: ${q(asset.resourceName)}, fileExtension: ${q(asset.ext)})`;
    }
  } else {
    const horizontal = (value(p.get("arrangement")) || value(p.get("orientation"))).toLowerCase() === "horizontal";
    const content = children || (text ? `Text(${q(text)})` : "EmptyView()");
    result = horizontal
      ? `HStack(alignment: .center, spacing: 8) { ${content} }`
      : `VStack(alignment: .leading, spacing: 8) { ${content} }`;
  }
  const bg = safeColor(value(p.get("background")));
  const fg = safeColor(value(p.get("color")));
  const width = dimension(value(p.get("width")));
  const height = dimension(value(p.get("height")));
  const padding = dimension(value(p.get("padding")));
  if (bg) result += `.padding(4).background(Color(hex: 0x${bg}))`;
  if (fg) result += `.foregroundStyle(Color(hex: 0x${fg}))`;
  if (width !== undefined || height !== undefined) {
    result += `.frame(${width === undefined ? "" : "width: " + width}${width !== undefined && height !== undefined ? ", " : ""}${height === undefined ? "" : "height: " + height}, alignment: .leading)`;
  }
  if (padding !== undefined) result += `.padding(${padding})`;
  return result;
}

function swiftSource(compiled: ZCompiledProject, media: Map<string, Media>, diagnostics: string[]): string {
  const pages = [...compiled.project.files.keys()];
  const lowered = new Map<string, ReturnType<typeof lowerZBehavior>["program"]>();
  for (const [name, file] of compiled.project.files) {
    const result = lowerZBehavior(file.compilation.ast, file.semantic, pages);
    diagnostics.push(...result.diagnostics.map(item => item.code + ": " + item.message));
    if (result.ok) lowered.set(name, result.program);
    for (const action of result.program.actions) for (const step of action.steps) {
      if (step.kind === "call capability") diagnostics.push(`ZIOS2001: ${name} action ${action.name} calls capability ${step.capability}; no trusted iOS provider is registered.`);
    }
  }
  const pageCases = pages.map(name => {
    const file = compiled.project.files.get(name)!;
    const program = lowered.get(name);
    const activities = new Map((program?.activities ?? []).map(a => [a.elementId, a.task]));
    const body = file.compilation.ast.body.map(node => node.kind === "element"
      ? renderElement(node, name, activities, media, diagnostics)
      : "EmptyView()").join(";\n");
    return `case ${q(name)}: VStack(alignment: .leading, spacing: 12) { ${body} }.frame(maxWidth: .infinity, maxHeight: .infinity, alignment: .topLeading).padding()`;
  }).join("\n");
  const taskCases: string[] = [];
  for (const [page, program] of lowered) {
    for (const task of program.tasks) {
      const action = program.actions.find(a => a.name === task.action);
      if (!action) continue;
      const steps = action.steps.map(step => {
        if (step.kind === "set state") return `zState[${q(step.key)}] = ${q(String(step.value))}`;
        if (step.kind === "wait") return `try? await Task.sleep(nanoseconds: ${Math.max(0, step.milliseconds) * 1_000_000})`;
        if (step.kind === "navigate") return `currentPage = ${q(step.page)}`;
        return "";
      }).filter(Boolean).join("\n");
      const transition = program.transitions?.find(t => t.afterTask === task.name);
      taskCases.push(`case ${q(page + ":" + task.name)}: ${steps}${transition ? "\ncurrentPage = " + q(transition.page) : ""}`);
    }
  }
  return `import SwiftUI
import AVKit
import AVFoundation
import UIKit

@main
struct ZGeneratedApp: App {
    var body: some Scene { WindowGroup { ZRootView() } }
}

struct ZRootView: View {
    @State private var currentPage = ${q(compiled.project.entry)}
    @State private var zState: [String: String] = [:]
    var body: some View {
        NavigationStack {
            Group {
                switch currentPage {
                ${pageCases}
                default: Text("Unknown Z page")
                }
            }
        }
    }
    @MainActor private func runZTask(_ task: String) async {
        let key = currentPage + ":" + task
        switch key {
        ${taskCases.join("\n")}
        default: break
        }
    }
}

struct ZAudioPlayer: View {
    let resource: String
    let fileExtension: String
    @State private var player: AVPlayer?
    @State private var playing = false
    var body: some View {
        Button(playing ? "Pause audio" : "Play audio") {
            if playing { player?.pause(); playing = false }
            else if let path = Bundle.main.path(forResource: resource, ofType: fileExtension) {
                let next = AVPlayer(url: URL(fileURLWithPath: path)); player = next; next.play(); playing = true
            }
        }
        .onDisappear { player?.pause(); player = nil; playing = false }
    }
}

extension Color {
    init(hex: UInt32) {
        self.init(.sRGB, red: Double((hex >> 16) & 0xff) / 255,
                  green: Double((hex >> 8) & 0xff) / 255,
                  blue: Double(hex & 0xff) / 255, opacity: 1)
    }
}
`;
}


function validMedia(ext: string, bytes: Uint8Array): boolean {
  const ascii = (start: number, length: number) => String.fromCharCode(...bytes.slice(start, start + length));
  switch (ext) {
    case "png": return bytes.length >= 8 && bytes[0] === 0x89 && ascii(1, 3) === "PNG" && bytes[4] === 0x0d && bytes[5] === 0x0a && bytes[6] === 0x1a && bytes[7] === 0x0a;
    case "jpg": case "jpeg": return bytes.length >= 3 && bytes[0] === 0xff && bytes[1] === 0xd8 && bytes[2] === 0xff;
    case "gif": return bytes.length >= 6 && ["GIF87a", "GIF89a"].includes(ascii(0, 6));
    case "webp": return bytes.length >= 12 && ascii(0, 4) === "RIFF" && ascii(8, 4) === "WEBP";
    case "mp4": case "mov": case "m4v": case "m4a": return bytes.length >= 12 && ascii(4, 4) === "ftyp";
    case "mp3": return bytes.length >= 3 && (ascii(0, 3) === "ID3" || (bytes[0] === 0xff && (bytes[1] & 0xe0) === 0xe0));
    case "wav": return bytes.length >= 12 && ascii(0, 4) === "RIFF" && ascii(8, 4) === "WAVE";
    case "aac": return bytes.length >= 2 && bytes[0] === 0xff && (bytes[1] & 0xf6) === 0xf0;
    case "caf": return bytes.length >= 4 && ascii(0, 4) === "caff";
    default: return false;
  }
}

/** Generates a native SwiftUI iOS app project. Media must be explicitly bound to local project assets. */
export function generateZIOSProject(
  compiled: ZCompiledProject,
  bindings: readonly ZIOSAssetBinding[] = []
): ZIOSProject {
  const diagnostics = compiled.diagnostics.map(item => item.code + ": " + item.message);
  if (!compiled.ok) return { files: new Map(), diagnostics: [...diagnostics, "ZIOS0001: Project compilation failed."], ok: false };
  const media = new Map<string, Media>(), outputs = new Set<string>();
  let total = 0;
  if (!Array.isArray(bindings)) {
    return { files: new Map(), diagnostics: [...diagnostics, "ZIOS1000: Media bindings must be an array."], ok: false };
  }
  for (const candidate of bindings as readonly unknown[]) {
    if (!candidate || typeof candidate !== "object" || Array.isArray(candidate)) {
      diagnostics.push("ZIOS1000: Media binding must be an object.");
      continue;
    }
    const binding = candidate as Partial<ZIOSAssetBinding>;
    if (typeof binding.page !== "string" || typeof binding.elementId !== "string" ||
        typeof binding.resourceName !== "string" || !(binding.bytes instanceof Uint8Array)) {
      diagnostics.push("ZIOS1000: Media binding requires string page/element/resource names and Uint8Array bytes.");
      continue;
    }
    const file = compiled.project.files.get(binding.page);
    const element = file?.semantic.symbols.get(binding.elementId);
    if (!file || !element || !IDENTIFIER.test(binding.page) || !IDENTIFIER.test(binding.elementId)) {
      diagnostics.push("ZIOS1002: Asset binding references an unknown page or element.");
      continue;
    }
    const tag = element.name.toLowerCase();
    if (!["image", "video", "audio"].includes(tag)) {
      diagnostics.push("ZIOS1003: Asset binding target must be an image, video or audio element.");
      continue;
    }
    const ext = EXTENSION.exec(binding.resourceName)?.[1]?.toLowerCase();
    if (binding.resourceName.length > 128 || !ext || !RESOURCE.test(binding.resourceName.replace(/\.[^.]+$/, ""))) {
      diagnostics.push("ZIOS1004: Unsafe or unsupported media resource name.");
      continue;
    }
    const key = binding.page + "#" + binding.elementId;
    const output = "Resources/" + binding.resourceName;
    if (media.has(key) || outputs.has(output)) {
      diagnostics.push("ZIOS1005: Duplicate iOS media binding or resource path.");
      continue;
    }
    if (!(binding.bytes instanceof Uint8Array) || binding.bytes.length === 0 || binding.bytes.length > MAX_ASSET || total + binding.bytes.length > MAX_TOTAL) {
      diagnostics.push("ZIOS1006: Media asset is empty or exceeds the 32 MiB per-file / 128 MiB total limit.");
      continue;
    }
    if (!validMedia(ext, binding.bytes)) {
      diagnostics.push("ZIOS1007: Media bytes do not match the declared resource extension: " + binding.resourceName);
      continue;
    }
    total += binding.bytes.length;
    media.set(key, { resourceName: binding.resourceName.replace(/\.[^.]+$/, ""), ext });
    outputs.add(output);
  }
  const source = swiftSource(compiled, media, diagnostics);
  if (diagnostics.some(item => item.startsWith("ZIOS1") || item.startsWith("ZIOS2"))) {
    return { files: new Map(), diagnostics, ok: false };
  }
  const files = new Map<string, string | Uint8Array>();
  files.set("project.yml", `name: ZGeneratedApp
options:
  bundleIdPrefix: com.pmbsiam
  deploymentTarget:
    iOS: "16.0"
settings:
  base:
    SWIFT_VERSION: "5.9"
    IPHONEOS_DEPLOYMENT_TARGET: "16.0"
targets:
  ZGeneratedApp:
    type: application
    platform: iOS
    sources:
      - Sources
    resources:
      - Resources
    settings:
      base:
        PRODUCT_BUNDLE_IDENTIFIER: com.pmbsiam.zgenerated
        INFOPLIST_KEY_CFBundleDisplayName: Z App
        GENERATE_INFOPLIST_FILE: YES
`);
  files.set("Sources/ZApp.swift", source);
  for (const binding of bindings) files.set("Resources/" + binding.resourceName, binding.bytes);
  files.set("README.md", "# Z native iOS project\n\nThis is a native SwiftUI app project, not a WebView wrapper. Install XcodeGen, then run `xcodegen generate -s project.yml` and `xcodebuild -project ZGeneratedApp.xcodeproj -scheme ZGeneratedApp -sdk iphonesimulator -destination 'generic/platform=iOS Simulator' CODE_SIGNING_ALLOWED=NO build`. A distributable IPA requires an Apple Distribution certificate and provisioning profile.\n");
  return { files, diagnostics, ok: true };
}
