import * as vscode from "vscode";
import type { ThemedToken } from "shiki/core";
import {
  anchorSelection, docComment, findSelection, findSymbol, findSymbolPath, signatureLineCount,
  type Pin, type SelectionPin, type SelectionTarget, type SymbolNode, type SymbolPin,
} from "@punaise/core";
import { documentLines, fetchSymbols, toNode } from "./pinCommand";
import { StyleClasses, type CodeHighlighter } from "./highlighter";
import { renderDocMarkdown } from "./docMarkdown";

/** How far above a symbol to look for its leading doc comment. */
const DOC_LOOKBACK = 60;

export interface RenderedPins {
  html: string;
  css: string;
}

/** What the view keeps between renders, so updates only redo cards that changed. */
export interface RenderContext {
  highlighter: CodeHighlighter;
  classes: StyleClasses;
  expanded: ReadonlySet<string>;
  /** Pin id → key of what its card currently shows. */
  shown: Map<string, string>;
  /** Called when a selection pin's lines were found somewhere else, so the stored anchor can follow them. */
  onMoved?: (id: string, target: Omit<SelectionTarget, "path">) => void;
}

/** Renders every pin as a page body plus token styles. */
export async function renderPins(pins: readonly Pin[], expanded: ReadonlySet<string>, highlighter: CodeHighlighter): Promise<RenderedPins> {
  const context: RenderContext = { highlighter, classes: new StyleClasses(), expanded, shown: new Map() };
  const cards = await renderCards(pins, context);
  return { html: cards.map((card) => card.html).join("\n"), css: context.classes.css() };
}

/**
 * Renders the cards whose source text or resolution changed since they were last shown, and
 * records them in `context.shown`. All file access happens here, in the extension host.
 */
export async function renderCards(pins: readonly Pin[], context: RenderContext): Promise<{ id: string; html: string }[]> {
  const files = new Map<string, Promise<ResolvedFile | undefined>>();
  const cards: { id: string; html: string }[] = [];
  for (const pin of pins) {
    let file = files.get(pin.path);
    if (!file) files.set(pin.path, (file = resolveFile(pin.path)));
    const source = pin.type === "symbol" ? sourceOf(pin, await file) : selectionSource(pin, await file, context);
    const key = `${pin.note ?? ""}\n${source.key}`;
    if (context.shown.get(pin.id) === key) continue;
    context.shown.set(pin.id, key);
    cards.push({ id: pin.id, html: await renderCard(pin, source, context) });
  }
  return cards;
}

interface Source {
  key: string;
  document?: vscode.TextDocument;
  /** First line shown, and the line to highlight from: a top-level symbol starts in the grammar's initial state. */
  first?: number;
  top?: number;
  lines?: string[];
  doc?: string;
}

function sourceOf(pin: SymbolPin, file: ResolvedFile | undefined): Source {
  const path = file && findSymbolPath(file.symbols, pin.symbol);
  const node = path?.at(-1);
  if (!file || !path || !node) return { key: file ? "not found" : "no file" };
  const { start, end } = node.range;
  const lines = Array.from({ length: end.line - start.line + 1 }, (_, i) => file.document.lineAt(start.line + i).text);
  const first = Math.max(0, start.line - DOC_LOOKBACK);
  const before = Array.from({ length: start.line - first }, (_, i) => file.document.lineAt(first + i).text);
  const doc = docComment(before, lines, signatureLineCount(lines));
  const top = path[0]?.range.start.line ?? start.line;
  return { key: `${doc ?? ""}\n${lines.join("\n")}`, document: file.document, first: start.line, top, lines, doc };
}

/** Finds a selection pin's lines, and reports them through `onMoved` when they are no longer where the pin says. */
function selectionSource(pin: SelectionPin, file: ResolvedFile | undefined, context: RenderContext): Source {
  if (!file) return { key: "no file" };
  const all = documentLines(file.document);
  const range = findSelection(file.symbols, all, pin);
  if (!range) return { key: "not found" };
  const current = anchorSelection(file.symbols, all, range);
  if (!sameAnchor(current, pin)) context.onMoved?.(pin.id, current);
  const lines = all.slice(range.start, range.end + 1);
  const top = file.symbols.find((node) => node.range.start.line <= range.start && node.range.end.line >= range.start)?.range.start.line ?? range.start;
  return { key: `${range.start}\n${lines.join("\n")}`, document: file.document, first: range.start, top, lines };
}

function sameAnchor(a: Omit<SelectionTarget, "path">, b: Omit<SelectionTarget, "path">): boolean {
  const { container, startLine, endLine } = a.anchor;
  return (
    container.join("\0") === b.anchor.container.join("\0") && startLine === b.anchor.startLine && endLine === b.anchor.endLine &&
    a.hashes.selection === b.hashes.selection && a.hashes.before === b.hashes.before && a.hashes.after === b.hashes.after
  );
}

async function renderCard(pin: Pin, source: Source, context: RenderContext): Promise<string> {
  const id = escapeHtml(pin.id);
  const { document, first, top, lines: text, doc } = source;
  const names = pin.type === "symbol" ? [...pin.symbol.container, pin.symbol.name] : pin.anchor.container;
  const title = escapeHtml(names.length > 0 ? names.join(" › ") : (pin.path.split("/").at(-1) ?? pin.path));
  const kind = pin.type === "symbol" ? pin.symbol.kind : first !== undefined && text ? `lines ${first + 1}–${first + text.length}` : "selection";
  const addNote = pin.note ? "" : `<button class="link add-note" data-note="${id}" aria-label="Add note to ${title}">Add note</button>`;
  const note = pin.note ? `<div class="note-row"><button class="note-text" data-note="${id}" title="Edit note">${escapeHtml(pin.note)}</button></div>` : "";
  const link =
    addNote +
    `<button class="open" data-open="${id}" title="Open in editor" aria-label="Open ${title} in editor">↗</button>` +
    `<button class="remove" data-remove="${id}" title="Remove pin" aria-label="Remove pin ${title}">×</button>`;
  const header = `<span class="name">${title}</span> <span class="kind">${kind}</span> <span class="path">${escapeHtml(pin.path)}</span>${link}`;
  if (!document || first === undefined || top === undefined || !text) {
    return `<div class="pin unresolved" data-id="${id}"><div class="header" tabindex="0" draggable="true" aria-keyshortcuts="Alt+ArrowUp Alt+ArrowDown">${header}</div>${note}<p class="note">Not found in ${escapeHtml(pin.path)}.</p></div>`;
  }
  const tokens = await context.highlighter.tokenize(document, top, first + text.length - 1);
  const lines = tokens?.slice(first - top) ?? text.map((line) => [{ content: line, offset: 0 }]);
  const indent = Math.min(...text.filter((line) => line.trim()).map((line) => line.length - line.trimStart().length));
  const dedented = lines.map((line) => dropPrefix(line, indent));
  if (pin.type === "selection") {
    return `<div class="pin selection" data-id="${id}"><div class="header" tabindex="0" draggable="true" aria-keyshortcuts="Alt+ArrowUp Alt+ArrowDown">${header}</div>${note}<pre class="code body">${linesToHtml(dedented, context.classes)}</pre></div>`;
  }
  const signature = linesToHtml(dedented.slice(0, signatureLineCount(text)), context.classes);
  const body = linesToHtml(dedented, context.classes);
  return `<details class="pin" data-id="${id}"${context.expanded.has(pin.id) ? " open" : ""}>
<summary draggable="true" aria-keyshortcuts="Alt+ArrowUp Alt+ArrowDown"><div class="header">${header}</div>${note}<pre class="code signature">${signature}</pre>${doc ? `<div class="doc">${renderDocMarkdown(doc)}</div>` : ""}</summary>
<pre class="code body">${body}</pre>
</details>`;
}

interface ResolvedFile {
  document: vscode.TextDocument;
  symbols: SymbolNode[];
}

/** Opens a pinned file and gets its symbols; undefined when the file is not in the workspace. */
async function resolveFile(path: string): Promise<ResolvedFile | undefined> {
  const uri = await locate(path);
  if (!uri) return undefined;
  const document = await vscode.workspace.openTextDocument(uri);
  const symbols = await fetchSymbols(uri, 5000);
  const hierarchical = symbols?.every((s) => "children" in s) ? (symbols as vscode.DocumentSymbol[]) : [];
  return { document, symbols: hierarchical.map(toNode) };
}

/** Opens the pin's file and finds its symbol or lines. `range` is undefined when they are not found. */
async function resolvePin(pin: Pin): Promise<{ document: vscode.TextDocument; range?: vscode.Range } | undefined> {
  const file = await resolveFile(pin.path);
  if (!file) return undefined;
  const { document, symbols } = file;
  if (pin.type === "symbol") {
    const node = findSymbol(symbols, pin.symbol);
    return { document, range: node && new vscode.Range(node.range.start.line, node.range.start.character, node.range.end.line, node.range.end.character) };
  }
  const found = findSelection(symbols, documentLines(document), pin);
  return { document, range: found && new vscode.Range(found.start, 0, found.end, document.lineAt(found.end).text.length) };
}

/** Opens the pin's file in the active editor group at its symbol or lines, or at the top if they are not found. */
export async function openPin(pin: Pin): Promise<"opened" | "fileMissing"> {
  const resolved = await resolvePin(pin);
  if (!resolved) {
    void vscode.window.showWarningMessage(`Punaise: ${pin.path} could not be found in the workspace.`);
    return "fileMissing";
  }
  const range = resolved.range ?? new vscode.Range(0, 0, 0, 0);
  const editor = await vscode.window.showTextDocument(resolved.document, { viewColumn: vscode.ViewColumn.Active });
  editor.selection = new vscode.Selection(range.start, pin.type === "selection" ? range.end : range.start);
  editor.revealRange(range, vscode.TextEditorRevealType.AtTop);
  return "opened";
}

/** Finds a workspace-relative path in the first workspace folder that has it. */
async function locate(path: string): Promise<vscode.Uri | undefined> {
  for (const folder of vscode.workspace.workspaceFolders ?? []) {
    const uri = vscode.Uri.joinPath(folder.uri, path);
    try {
      await vscode.workspace.fs.stat(uri);
      return uri;
    } catch {
      // not in this folder
    }
  }
  return undefined;
}

/** Removes the first `count` characters of a line, across tokens. */
function dropPrefix(line: ThemedToken[], count: number): ThemedToken[] {
  let remaining = count;
  const result: ThemedToken[] = [];
  for (const token of line) {
    const cut = Math.min(remaining, token.content.length);
    remaining -= cut;
    if (cut < token.content.length) result.push({ ...token, content: token.content.slice(cut) });
  }
  return result;
}

function linesToHtml(lines: ThemedToken[][], classes: StyleClasses): string {
  return lines.map((line) => line.map((t) => `<span class="${classes.classFor(t)}">${escapeHtml(t.content)}</span>`).join("")).join("\n");
}

export function escapeHtml(text: string): string {
  return text.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;");
}
