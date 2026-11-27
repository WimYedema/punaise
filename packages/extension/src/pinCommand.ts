import * as vscode from "vscode";
import { anchorSelection, symbolAtPosition, type AddResult, type PinStore, type SymbolKind, type SymbolNode } from "@punaise/core";

export type PinOutcome =
  | { kind: "pinned" | "alreadyPinned"; result: AddResult }
  | { kind: "noEditor" | "untitled" | "noSymbols" | "notInSymbol" | "noSelection" }
  | { kind: "noProvider" | "flatSymbols"; languageId: string };

/** How long to wait for a language server that is still starting (Pylance took about 5 s in PUN-003). */
const DEFAULT_WAIT_MS = 10_000;

/**
 * Pins the innermost symbol at the cursor of the active editor, or the selected lines when the
 * selection covers at least one whole line. A selection inside one line, such as a double-clicked
 * name, still pins the symbol.
 */
export async function pinCurrentSymbol(store: PinStore, waitMs = DEFAULT_WAIT_MS): Promise<PinOutcome> {
  const editor = vscode.window.activeTextEditor;
  if (!editor) return { kind: "noEditor" };
  if (coversWholeLine(editor)) return pinSelection(store, waitMs);
  const document = editor.document;
  if (document.isUntitled) return { kind: "untitled" };

  const symbols = await fetchSymbols(document.uri, waitMs);
  if (symbols === undefined) return { kind: "noProvider", languageId: document.languageId };
  if (symbols.length === 0) return { kind: "noSymbols" };
  if (!isHierarchical(symbols)) return { kind: "flatSymbols", languageId: document.languageId };

  const symbol = symbolAtPosition(symbols.map(toNode), editor.selection.active);
  if (!symbol) return { kind: "notInSymbol" };

  const result = store.add({ path: workspacePath(document.uri), symbol });
  return { kind: result.added ? "pinned" : "alreadyPinned", result };
}

/**
 * Pins the selected lines of the active editor, extended to whole lines, anchored to the innermost
 * enclosing symbol or, without one or without a language server, to the file (decision D-7).
 */
export async function pinSelection(store: PinStore, waitMs = DEFAULT_WAIT_MS): Promise<PinOutcome> {
  const editor = vscode.window.activeTextEditor;
  if (!editor) return { kind: "noEditor" };
  const { document, selection } = editor;
  if (document.isUntitled) return { kind: "untitled" };
  const start = selection.start.line;
  // A selection of whole lines usually ends at the start of the next line, which is not part of it.
  const end = selection.end.character === 0 && selection.end.line > start ? selection.end.line - 1 : selection.end.line;
  const lines = documentLines(document);
  if (selection.isEmpty || lines.slice(start, end + 1).every((line) => line.trim() === "")) return { kind: "noSelection" };

  const symbols = await fetchSymbols(document.uri, waitMs);
  const nodes = symbols && isHierarchical(symbols) ? symbols.map(toNode) : [];
  const result = store.add({ path: workspacePath(document.uri), ...anchorSelection(nodes, lines, { start, end }) });
  return { kind: result.added ? "pinned" : "alreadyPinned", result };
}

function coversWholeLine({ selection, document }: vscode.TextEditor): boolean {
  if (selection.isEmpty) return false;
  if (selection.start.line !== selection.end.line) return true;
  const line = document.lineAt(selection.start.line);
  return selection.start.character <= line.firstNonWhitespaceCharacterIndex && selection.end.character >= line.text.trimEnd().length;
}

export const documentLines =(document: vscode.TextDocument): string[] => document.getText().split(/\r?\n/);

/** The path stored in pins: relative to the workspace folder, with forward slashes. */
export function workspacePath(uri: vscode.Uri): string {
  return vscode.workspace.asRelativePath(uri, false).replace(/\\/g, "/");
}

type ProviderResult = (vscode.DocumentSymbol | vscode.SymbolInformation)[] | undefined;

/**
 * The provider returns undefined both while a language server is starting and when there is
 * none, so retry for a while before giving up (see docs/spikes/symbol-identity.md).
 */
export async function fetchSymbols(uri: vscode.Uri, waitMs: number): Promise<ProviderResult> {
  const query = () => vscode.commands.executeCommand<ProviderResult>("vscode.executeDocumentSymbolProvider", uri);
  const first = await query();
  if (first !== undefined || waitMs <= 0) return first;
  return vscode.window.withProgress(
    { location: vscode.ProgressLocation.Window, title: "Punaise: waiting for the language server" },
    async () => {
      const deadline = Date.now() + waitMs;
      while (Date.now() < deadline) {
        await new Promise((resolve) => setTimeout(resolve, 300));
        const symbols = await query();
        if (symbols !== undefined) return symbols;
      }
      return undefined;
    },
  );
}

function isHierarchical(symbols: (vscode.DocumentSymbol | vscode.SymbolInformation)[]): symbols is vscode.DocumentSymbol[] {
  return symbols.every((symbol) => "children" in symbol);
}

export function toNode(symbol: vscode.DocumentSymbol): SymbolNode {
  return { name: symbol.name, kind: toKind(symbol.kind), range: symbol.range, children: symbol.children.map(toNode) };
}

/** `vscode.SymbolKind.EnumMember` becomes `enumMember`. */
export function toKind(kind: vscode.SymbolKind): SymbolKind {
  const name = vscode.SymbolKind[kind];
  return (name.charAt(0).toLowerCase() + name.slice(1)) as SymbolKind;
}

/** Tells the user what happened, specifically, instead of failing silently. */
export function showOutcome(outcome: PinOutcome): void {
  const name = (result: AddResult) => (result.pin.type === "symbol" ? result.pin.symbol.name : "the selection");
  switch (outcome.kind) {
    case "pinned":
      vscode.window.setStatusBarMessage(`Punaise: pinned ${name(outcome.result)}`, 3000);
      return;
    case "alreadyPinned":
      vscode.window.setStatusBarMessage(`Punaise: ${name(outcome.result)} is already pinned`, 3000);
      return;
    case "noSelection":
      void vscode.window.showInformationMessage("Punaise: select the lines of code to pin first.");
      return;
    case "noEditor":
      void vscode.window.showInformationMessage("Punaise: open a file and put the cursor in a function or class to pin it.");
      return;
    case "untitled":
      void vscode.window.showInformationMessage("Punaise: save the file first. Only symbols in saved files can be pinned.");
      return;
    case "noSymbols":
      void vscode.window.showInformationMessage("Punaise: the language server found no symbols in this file.");
      return;
    case "notInSymbol":
      void vscode.window.showInformationMessage("Punaise: the cursor is not inside a function, class or other symbol. Move it into one and try again.");
      return;
    case "noProvider":
      void vscode.window.showWarningMessage(
        `Punaise: no symbols are available for ${outcome.languageId} files. The language server may still be loading, so try again in a moment. ` +
          `If this keeps happening, install an extension that provides symbols for ${outcome.languageId}.`,
      );
      return;
    case "flatSymbols":
      void vscode.window.showWarningMessage(
        `Punaise: the ${outcome.languageId} language server reports symbols without nesting, which Punaise does not support yet.`,
      );
      return;
  }
}
