import type { editor } from "monaco-editor";

export function registerZLanguage(monaco: typeof import("monaco-editor")) {
  const id = "z-language";
  if (monaco.languages.getLanguages().some(language => language.id === id)) return;
  monaco.languages.register({ id, extensions: [".z"], aliases: ["Z", "z"] });
  monaco.languages.setMonarchTokensProvider(id, {
    tokenizer: {
      root: [
        [/^\s*[a-zA-Z][a-zA-Z ]*(?=\s*:)/, "attribute.name"],
        [/#(?:[\w]+)/, "tag"],
        [/@(?:[\w]+)/, "variable"],
        [/:/, "delimiter"],
        [/\.{1,}/, "delimiter"],
        [/(?:receiving data|sending data)(?=\.\.\.)/, "keyword"],
        [/(?:div|button|h1|h2|p|img|image|video|audio|input|text|file|target|format|API|activity|action|click|open|stay|arrangement|margin top|margin bottom)/, "keyword"],
        [/#(?:[0-9a-fA-F]{3,8})\b/, "number.hex"],
        [/\b\d+(?:\.\d+)?(?:px|cm|in|s)?\b/, "number"],
        [/"[^"]*"/, "string"],
        [/'[^']*'/, "string"]
      ]
    }
  });
  monaco.editor.defineTheme("z-studio-dark", {
    base: "vs-dark", inherit: true,
    rules: [
      { token: "attribute.name", foreground: "9DABFF" },
      { token: "keyword", foreground: "C5A4FF" },
      { token: "tag", foreground: "F0B879" },
      { token: "variable", foreground: "7ED6C2" },
      { token: "number", foreground: "E8B77B" },
      { token: "number.hex", foreground: "E8B77B" },
      { token: "string", foreground: "B7D99A" }
    ],
    colors: { "editor.background": "#171820", "editorLineNumber.foreground": "#55596B", "editorLineNumber.activeForeground": "#B9B3D9" }
  });
}
