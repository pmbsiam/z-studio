export type ZPosition = {
  file: string;
  line: number;
  column: number;
  offset: number;
};

export type ZDiagnostic = {
  code: string;
  severity: "error" | "warning";
  message: string;
  start: ZPosition;
  end: ZPosition;
};

export type ZProperty = {
  kind: "property";
  name: string;
  value: string;
  location: ZPosition;
};

export type ZElement = {
  kind: "element";
  name: string;
  dotDepth: number;
  location: ZPosition;
  properties: ZProperty[];
  children: ZElement[];
};

export type ZDocument = {
  kind: "document";
  file: string;
  body: Array<ZElement | ZProperty>;
};

export type ZCompileResult = {
  ast: ZDocument;
  diagnostics: ZDiagnostic[];
  ok: boolean;
};
