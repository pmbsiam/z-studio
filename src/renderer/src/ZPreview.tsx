import React from "react";
import type { ZDocument, ZElement } from "../../compiler";

const TAGS: Record<string, string> = {
  div: "div",
  button: "button",
  h1: "h1",
  h2: "h2",
  p: "p",
  span: "span",
  text: "span",
  input: "input",
  img: "img",
  image: "img",
  video: "video",
  audio: "audio"
};

const COLORS = new Set([
  "black", "white", "red", "green", "blue", "yellow", "orange", "purple",
  "pink", "gray", "grey", "transparent", "navy", "teal", "silver",
  "maroon", "olive", "lime", "aqua", "fuchsia", "currentcolor"
]);

function safeColor(value: string): string | undefined {
  const candidate = value.trim();
  if (/^#[0-9a-fA-F]{3,8}$/.test(candidate)) return candidate;
  if (COLORS.has(candidate.toLowerCase())) return candidate;
  if (/^rgba?\([\d.% ,]+\)$/i.test(candidate)) return candidate;
  return undefined;
}

function safeLength(value: string): string | undefined {
  const candidate = value.trim();
  if (/^(?:0|\d+(?:\.\d+)?(?:px|cm|in|%|rem|em|vh|vw))$/i.test(candidate)) return candidate;
  if (/^(?:auto|fit-content|min-content|max-content)$/i.test(candidate)) return candidate;
  return undefined;
}

function safeSpacing(value: string): string | undefined {
  const parts = value.trim().split(/\s+/);
  if (parts.length < 1 || parts.length > 4) return undefined;
  const safe = parts.map(safeLength);
  return safe.every(Boolean) ? safe.join(" ") : undefined;
}

function styleFor(element: ZElement): React.CSSProperties {
  const style: Record<string, string> = {};
  const styleProperties: Record<string, string> = {
    background: "backgroundColor",
    "background color": "backgroundColor",
    "font size": "fontSize",
    "font weight": "fontWeight",
    "border radius": "borderRadius",
    "align items": "alignItems",
    "justify content": "justifyContent",
    "flex direction": "flexDirection",
    "text align": "textAlign",
    "min width": "minWidth",
    "max width": "maxWidth",
    "min height": "minHeight",
    "max height": "maxHeight"
  };

  for (const property of element.properties) {
    const name = property.name.toLowerCase();
    const key = styleProperties[name] ?? name.replace(/ ([a-z])/g, (_, letter: string) => letter.toUpperCase());
    let safe: string | undefined;

    if (name === "color" || name === "background" || name === "background color") {
      safe = safeColor(property.value);
    } else if (["padding", "margin", "gap", "border radius", "width", "height", "min width", "max width", "min height", "max height", "top", "right", "bottom", "left"].includes(name)) {
      safe = name === "padding" || name === "margin" ? safeSpacing(property.value) : safeLength(property.value);
    } else if (name === "display") {
      const value = property.value.trim().toLowerCase();
      if (["none", "block", "inline", "inline-block", "flex", "grid"].includes(value)) safe = value;
    } else if (name === "position") {
      const value = property.value.trim().toLowerCase();
      if (["static", "relative", "absolute", "fixed", "sticky"].includes(value)) safe = value;
    } else if (name === "align items") {
      const value = property.value.trim().toLowerCase();
      if (["stretch", "center", "flex-start", "flex-end", "baseline"].includes(value)) safe = value;
    } else if (name === "justify content") {
      const value = property.value.trim().toLowerCase();
      if (["flex-start", "flex-end", "center", "space-between", "space-around", "space-evenly"].includes(value)) safe = value;
    } else if (name === "flex direction") {
      const value = property.value.trim().toLowerCase();
      if (["row", "row-reverse", "column", "column-reverse"].includes(value)) safe = value;
    } else if (name === "text align") {
      const value = property.value.trim().toLowerCase();
      if (["left", "right", "center", "justify", "start", "end"].includes(value)) safe = value;
    } else if (name === "font weight") {
      const value = property.value.trim().toLowerCase();
      if (["normal", "bold", "lighter", "bolder"].includes(value) || /^(?:[1-9]00)$/.test(value)) safe = value;
    } else if (name === "overflow") {
      const value = property.value.trim().toLowerCase();
      if (["visible", "hidden", "auto", "scroll"].includes(value)) safe = value;
    } else if (name === "opacity") {
      const value = property.value.trim();
      if (/^(?:0(?:\.\d+)?|1(?:\.0+)?)$/.test(value)) safe = value;
    } else if (name === "border") {
      const value = property.value.trim();
      if (/^(?:0|\d+(?:\.\d+)?px) (?:solid|dashed|dotted) (?:#[0-9a-fA-F]{3,8}|[A-Za-z]+)$/.test(value)) safe = value;
    }

    if (safe !== undefined && /^[a-zA-Z][a-zA-Z0-9]*$/.test(key)) style[key] = safe;
  }

  return style as React.CSSProperties;
}

function safeMediaUrl(value: string): string | undefined {
  try {
    const url = new URL(value.trim());
    if (url.protocol !== "https:" || url.username || url.password) return undefined;
    return url.href;
  } catch {
    return undefined;
  }
}

type PreviewActivity = (elementId: string, trigger: "click" | "pointer touch") => void;

function renderElement(element: ZElement, key: string, onActivity?: PreviewActivity): React.ReactNode {
  const tag = TAGS[element.name];
  if (!tag) {
    return <div key={key} role="note" style={{ color: "#b45309", padding: 6, border: "1px dashed currentColor" }}>
      Unsupported preview element: {element.name}
    </div>;
  }

  const text = element.properties.find(property => property.name === "text")?.value;
  const id = element.properties.find(property => property.name === "id")?.value.trim();
  const alt = element.properties.find(property => property.name === "alt")?.value;
  const placeholder = element.properties.find(property => property.name === "placeholder")?.value;
  const srcValue = element.properties.find(property => property.name === "src")?.value;
  const src = srcValue ? safeMediaUrl(srcValue) : undefined;
  const typeValue = element.properties.find(property => property.name === "type")?.value.trim().toLowerCase();
  const inputType = ["text", "email", "number", "password", "search", "tel", "url"].includes(typeValue ?? "") ? typeValue : "text";
  const disabled = element.properties.some(property => property.name === "disabled" && property.value.trim().toLowerCase() === "true");
  const controls = element.properties.some(property => property.name === "controls" && property.value.trim().toLowerCase() === "true");
  const children = element.children.map((child, index) => renderElement(child, key + "-" + index, onActivity));
  const common = {
    key,
    id: id && /^[A-Za-z][A-Za-z0-9]*$/.test(id) ? id : undefined,
    style: styleFor(element),
    onClick: id ? () => onActivity?.(id, "click") : undefined,
    onPointerDown: id ? (event: React.PointerEvent) => { if (event.pointerType === "touch") onActivity?.(id, "pointer touch"); } : undefined
  };

  if (tag === "img") return <img {...common} src={src} alt={alt ?? ""} />;
  if (tag === "input") return <input {...common} type={inputType} placeholder={placeholder} disabled={disabled} />;
  if (tag === "video" || tag === "audio") {
    return React.createElement(tag, { ...common, src, controls, preload: "metadata" }, ...children);
  }
  if (tag === "button") return <button {...common} type="button" disabled={disabled}>{text ?? children}</button>;
  return React.createElement(tag, common, text ?? children);
}

export function ZPreview({ document, onActivity }: { document: ZDocument; onActivity?: PreviewActivity }) {
  const elements = document.body.filter((item): item is ZElement => item.kind === "element");
  if (elements.length === 0) {
    return <div style={{ width: "100%", height: "100%", display: "grid", placeItems: "center", color: "#8b8b96", fontSize: 11 }}>No visual elements yet.</div>;
  }

  return <div style={{ width: "100%", height: "100%", overflow: "auto", background: "#ffffff", color: "#111827", padding: 8 }}>
    {elements.map((element, index) => renderElement(element, document.file + "-" + index, onActivity))}
  </div>;
}
