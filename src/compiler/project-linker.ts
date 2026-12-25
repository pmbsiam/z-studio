import type { ZDiagnostic, ZPosition } from "./types";
import type { ZProjectResult } from "./project-resolver";

export type ZProjectSymbol = {
  kind: "page" | "element";
  /** Original, case-sensitive source identifier. */
  name: string;
  /** Owning page; for page symbols this equals name. */
  page: string;
  /** Stable, unambiguous internal identity. */
  qualifiedName: string;
  location: ZPosition;
};

export type ZProjectSymbolQuery =
  | { kind: "page"; name: string }
  | { kind: "element"; page: string; name: string };

export type ZProjectLinkResult = {
  /** Keys are page:<name> and element:<page>:<id>; identifiers are case-sensitive. */
  symbols: Map<string, ZProjectSymbol>;
  pages: Map<string, ZProjectSymbol>;
  elementsByPage: Map<string, Map<string, ZProjectSymbol>>;
  diagnostics: ZDiagnostic[];
  ok: boolean;
};

function issue(code: string, message: string, at: ZPosition): ZDiagnostic {
  return {
    code, severity: "error", message, start: at,
    end: { ...at, column: at.column + 1, offset: at.offset + 1 }
  };
}

const IDENTIFIER = /^[A-Za-z][A-Za-z0-9]*$/;
const fallbackPosition = (file: string): ZPosition => ({ file, line: 1, column: 1, offset: 0 });

/**
 * Links the complete statically-resolved project. Element IDs deliberately
 * remain page-scoped: no cross-page element visibility rule is assumed.
 */
export function linkZProject(project: ZProjectResult): ZProjectLinkResult {
  const diagnostics: ZDiagnostic[] = [];
  const symbols = new Map<string, ZProjectSymbol>();
  const pages = new Map<string, ZProjectSymbol>();
  const elementsByPage = new Map<string, Map<string, ZProjectSymbol>>();

  for (const [pageName, file] of project.files) {
    const at = file.compilation.ast.body[0]?.location ?? fallbackPosition(pageName + ".z");
    if (!IDENTIFIER.test(pageName) || pageName.toLowerCase() === "secrets" || file.name !== pageName) {
      diagnostics.push(issue("Z3303", "Resolved page identity is invalid or does not match its project key.", at));
      continue;
    }

    const pageSymbol: ZProjectSymbol = {
      kind: "page", name: pageName, page: pageName,
      qualifiedName: "page:" + pageName, location: at
    };
    if (pages.has(pageName)) {
      diagnostics.push(issue("Z3301", 'Duplicate page symbol "' + pageName + '".', at));
    } else {
      pages.set(pageName, pageSymbol);
      symbols.set(pageSymbol.qualifiedName, pageSymbol);
    }

    const pageElements = new Map<string, ZProjectSymbol>();
    for (const [id, element] of file.semantic.symbols) {
      if (!IDENTIFIER.test(id)) {
        diagnostics.push(issue("Z3304", 'Invalid element symbol "' + id + '" in page "' + pageName + '".', element.location));
        continue;
      }
      const key = "element:" + pageName + ":" + id;
      if (pageElements.has(id) || symbols.has(key)) {
        diagnostics.push(issue("Z3305", 'Duplicate element symbol "' + id + '" in page "' + pageName + '".', element.location));
        continue;
      }
      const symbol: ZProjectSymbol = {
        kind: "element", name: id, page: pageName,
        qualifiedName: key, location: element.location
      };
      pageElements.set(id, symbol);
      symbols.set(key, symbol);
    }
    elementsByPage.set(pageName, pageElements);
  }

  for (const [pageName, file] of project.files) {
    for (const reference of file.semantic.pageReferences) {
      if (!pages.has(reference.name)) {
        diagnostics.push(issue(
          "Z3302",
          'Page "' + reference.name + '" is not part of the resolved project. Page identifiers are case-sensitive.',
          reference.location
        ));
      }
    }
  }

  return {
    symbols, pages, elementsByPage, diagnostics,
    ok: diagnostics.every(item => item.severity !== "error")
  };
}

/** Resolves a symbol only within its declared namespace and visibility scope. */
export function resolveZProjectSymbol(
  linked: ZProjectLinkResult,
  query: ZProjectSymbolQuery
): ZProjectSymbol | undefined {
  if (!query || typeof query.name !== "string" || !IDENTIFIER.test(query.name)) return undefined;
  if (query.kind === "page") return linked.pages.get(query.name);
  if (query.kind === "element") {
    if (typeof query.page !== "string" || !IDENTIFIER.test(query.page)) return undefined;
    return linked.elementsByPage.get(query.page)?.get(query.name);
  }
  return undefined;
}
