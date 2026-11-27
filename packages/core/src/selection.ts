import { createHash } from "node:crypto";
import type { SelectionAnchor, SelectionHashes } from "./pin.js";
import { findSymbolPath, isPinnable, type SymbolNode } from "./symbolAtPosition.js";

/** Non-blank lines hashed as context on each side of a selection. */
const CONTEXT_LINES = 2;

/** Zero-based, inclusive line numbers in a file. */
export interface LineRange {
  start: number;
  end: number;
}

/** First 16 hex characters of the SHA-256 of the lines with all whitespace removed, so reformatting is not a change. */
export function hashLines(lines: readonly string[]): string {
  return createHash("sha256").update(lines.join("").replace(/\s+/g, "")).digest("hex").slice(0, 16);
}

/** The anchor and hashes for pinning `range` of a file's lines (decision D-7). */
export function anchorSelection(symbols: readonly SymbolNode[], lines: readonly string[], range: LineRange): { anchor: SelectionAnchor; hashes: SelectionHashes } {
  const path = enclosingPath(symbols, range);
  const first = path.at(-1)?.range.start.line ?? 0;
  return {
    anchor: { container: path.map((node) => node.name), startLine: range.start - first, endLine: range.end - first },
    hashes: hashesAt(lines, range),
  };
}

/**
 * Finds a pinned selection in a file. The selection hash at the stored offset wins; otherwise an
 * exact match elsewhere, preferring one inside the anchor, then the most matching context hashes,
 * then the one nearest the stored offset. Undefined when the lines match nowhere.
 */
export function findSelection(
  symbols: readonly SymbolNode[],
  lines: readonly string[],
  pin: { anchor: SelectionAnchor; hashes: SelectionHashes },
): LineRange | undefined {
  const { container, startLine, endLine } = pin.anchor;
  const length = endLine - startLine + 1;
  const node = container.length === 0 ? undefined : findSymbolPath(symbols, { name: container.at(-1) ?? "", container: container.slice(0, -1) })?.at(-1);
  const anchor: LineRange | undefined = container.length === 0 ? { start: 0, end: lines.length - 1 } : node && { start: node.range.start.line, end: node.range.end.line };
  const expected = (anchor?.start ?? 0) + startLine;
  const at = (start: number): LineRange => ({ start, end: start + length - 1 });
  const matches = (start: number) => hashLines(lines.slice(start, start + length)) === pin.hashes.selection;
  if (expected + length <= lines.length && matches(expected)) return at(expected);

  const rank = (start: number) => {
    const range = at(start);
    const inside = anchor !== undefined && range.start >= anchor.start && range.end <= anchor.end ? 1 : 0;
    const hashes = hashesAt(lines, range);
    const context = (hashes.before === pin.hashes.before ? 1 : 0) + (hashes.after === pin.hashes.after ? 1 : 0);
    return { start, inside, context, distance: Math.abs(start - expected) };
  };
  const candidates = [];
  for (let start = 0; start + length <= lines.length; start++) if (matches(start)) candidates.push(rank(start));
  candidates.sort((a, b) => b.inside - a.inside || b.context - a.context || a.distance - b.distance);
  return candidates[0] && at(candidates[0].start);
}

function hashesAt(lines: readonly string[], range: LineRange): SelectionHashes {
  const before: string[] = [];
  for (let i = range.start - 1; i >= 0 && before.length < CONTEXT_LINES; i--) if (lines[i]?.trim()) before.unshift(lines[i] ?? "");
  const after: string[] = [];
  for (let i = range.end + 1; i < lines.length && after.length < CONTEXT_LINES; i++) if (lines[i]?.trim()) after.push(lines[i] ?? "");
  return { selection: hashLines(lines.slice(range.start, range.end + 1)), before: hashLines(before), after: hashLines(after) };
}

/** The pinnable symbols containing every line of `range`, outermost first; empty at top level. */
function enclosingPath(symbols: readonly SymbolNode[], range: LineRange): SymbolNode[] {
  const path: SymbolNode[] = [];
  for (let level = symbols; ; ) {
    const node = level.find((n) => n.range.start.line <= range.start && n.range.end.line >= range.end && isPinnable(n, path.at(-1)));
    if (!node) return path;
    path.push(node);
    level = node.children;
  }
}
