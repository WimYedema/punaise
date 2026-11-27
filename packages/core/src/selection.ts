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
 * Where a pinned selection is now. `changed`: its anchor is there but the lines match nowhere, and
 * `range` is what now sits at the stored offset. `ambiguous`: the anchor is gone and several
 * copies of the lines tie, so the user has to pick one.
 */
export type SelectionMatch =
  | { state: "found" | "changed"; range: LineRange }
  | { state: "ambiguous"; candidates: LineRange[] }
  | { state: "missing" };

/**
 * Finds a pinned selection in a file. The selection hash at the stored offset wins; otherwise an
 * exact match elsewhere, preferring one inside the anchor, then the most matching context hashes,
 * then the one nearest the stored offset. Without its anchor the offset means nothing, so copies
 * that tie on context are ambiguous.
 */
export function findSelection(
  symbols: readonly SymbolNode[],
  lines: readonly string[],
  pin: { anchor: SelectionAnchor; hashes: SelectionHashes },
): SelectionMatch {
  const { container, startLine, endLine } = pin.anchor;
  const length = endLine - startLine + 1;
  const node = container.length === 0 ? undefined : findSymbolPath(symbols, { name: container.at(-1) ?? "", container: container.slice(0, -1) })?.at(-1);
  const anchor: LineRange | undefined = container.length === 0 ? { start: 0, end: lines.length - 1 } : node && { start: node.range.start.line, end: node.range.end.line };
  const expected = (anchor?.start ?? 0) + startLine;
  const at = (start: number): LineRange => ({ start, end: start + length - 1 });
  const matches = (start: number) => hashLines(lines.slice(start, start + length)) === pin.hashes.selection;
  if (expected + length <= lines.length && matches(expected)) return { state: "found", range: at(expected) };

  const rank = (start: number) => {
    const range = at(start);
    const inside = anchor !== undefined && range.start >= anchor.start && range.end <= anchor.end ? 1 : 0;
    const hashes = hashesAt(lines, range);
    const context = (hashes.before === pin.hashes.before ? 1 : 0) + (hashes.after === pin.hashes.after ? 1 : 0);
    return { start, inside, context, distance: Math.abs(start - expected) };
  };
  const candidates = [];
  for (let start = 0; start + length <= lines.length; start++) if (matches(start)) candidates.push(rank(start));
  candidates.sort((a, b) => b.inside - a.inside || b.context - a.context || (anchor ? a.distance - b.distance : a.start - b.start));
  const [best] = candidates;
  if (best && !anchor) {
    const tied = candidates.filter((c) => c.context === best.context);
    if (tied.length > 1) return { state: "ambiguous", candidates: tied.map((c) => at(c.start)) };
  }
  if (best) return { state: "found", range: at(best.start) };
  if (!anchor) return { state: "missing" };
  // Show what sits at the stored offset now, kept inside the anchor.
  const end = Math.min(anchor.end, expected + length - 1, lines.length - 1);
  return { state: "changed", range: { start: Math.max(anchor.start, Math.min(expected, end)), end } };
}

/** What changed between where a selection was last confirmed and where it is now, or undefined when nothing did. */
export function moveHint(confirmed: { anchor: SelectionAnchor; hashes: SelectionHashes }, current: { anchor: SelectionAnchor; hashes: SelectionHashes }): string | undefined {
  const was = confirmed.anchor;
  const now = current.anchor;
  const place = (anchor: SelectionAnchor) => (anchor.container.length > 0 ? anchor.container.join(" › ") : "the file");
  let hint: string;
  if (was.container.join("\0") !== now.container.join("\0")) {
    hint = `Now in ${place(now)}; was in ${place(was)}.`;
  } else if (was.startLine !== now.startLine) {
    const delta = now.startLine - was.startLine;
    hint = `Moved ${Math.abs(delta)} line${Math.abs(delta) === 1 ? "" : "s"} ${delta > 0 ? "down" : "up"} in ${place(now)}.`;
  } else {
    return undefined;
  }
  const context = confirmed.hashes.before === current.hashes.before || confirmed.hashes.after === current.hashes.after;
  return context ? hint : `${hint} The code around it is different, so this may be another copy of the lines.`;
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
