import type { SymbolIdentity, SymbolKind } from "./pin.js";

export interface Position {
  line: number;
  character: number;
}

/** A document symbol as a language server reports it, without any editor types. */
export interface SymbolNode {
  name: string;
  kind: SymbolKind;
  range: { start: Position; end: Position };
  children: SymbolNode[];
}

const CALLABLE_KINDS: readonly SymbolKind[] = ["function", "method", "constructor"];
const VALUE_KINDS: readonly SymbolKind[] = ["variable", "constant"];

/**
 * The symbol to pin for a cursor position: the innermost symbol containing it, skipping
 * parameters and locals (variables and constants directly inside a function or method).
 * See docs/spikes/symbol-identity.md.
 */
export function symbolAtPosition(symbols: readonly SymbolNode[], position: Position): SymbolIdentity | undefined {
  return symbolChainAtPosition(symbols, position).at(-1);
}

/** Every pinnable symbol containing a position, outermost first: e.g. a class, then its method. */
export function symbolChainAtPosition(symbols: readonly SymbolNode[], position: Position): SymbolIdentity[] {
  const found: SymbolIdentity[] = [];
  const chain: SymbolNode[] = [];
  let level = symbols;
  for (;;) {
    const node = smallestContaining(level, position);
    if (!node) return found;
    const parent = chain[chain.length - 1];
    if (isPinnable(node, parent)) {
      found.push({ name: node.name, kind: node.kind, container: chain.map((n) => n.name) });
    }
    chain.push(node);
    level = node.children;
  }
}

/** False for parameters and locals: variables and constants directly inside a function or method. */
export function isPinnable(node: SymbolNode, parent: SymbolNode | undefined): boolean {
  return !(parent && CALLABLE_KINDS.includes(parent.kind) && VALUE_KINDS.includes(node.kind));
}

function smallestContaining(nodes: readonly SymbolNode[], position: Position): SymbolNode | undefined {
  let best: SymbolNode | undefined;
  for (const node of nodes) {
    if (contains(node.range, position) && (!best || isSmaller(node.range, best.range))) best = node;
  }
  return best;
}

function contains(range: SymbolNode["range"], p: Position): boolean {
  return compare(range.start, p) <= 0 && compare(p, range.end) <= 0;
}

function isSmaller(a: SymbolNode["range"], b: SymbolNode["range"]): boolean {
  return compare(a.start, b.start) >= 0 && compare(a.end, b.end) <= 0;
}

function compare(a: Position, b: Position): number {
  return a.line - b.line || a.character - b.character;
}

/**
 * Finds a pinned symbol in a document's symbols. Name and container chain must match; kind breaks
 * ties (decision D-6), then the largest range, so TypeScript overloads resolve to the implementation.
 */
export function findSymbol(symbols: readonly SymbolNode[], identity: SymbolIdentity): SymbolNode | undefined {
  return findSymbolPath(symbols, identity)?.at(-1);
}

/** Like `findSymbol`, but returns the symbol's ancestors too, outermost first, ending with the symbol. */
export function findSymbolPath(symbols: readonly SymbolNode[], identity: Pick<SymbolIdentity, "name" | "container"> & { kind?: SymbolKind }): SymbolNode[] | undefined {
  let level: SymbolNode[][] = symbols.map((node) => [node]);
  for (const name of identity.container) {
    level = level.filter((path) => path.at(-1)?.name === name).flatMap((path) => path.at(-1)?.children.map((child) => [...path, child]) ?? []);
  }
  const candidates = level.filter((path) => path.at(-1)?.name === identity.name) as [SymbolNode, ...SymbolNode[]][];
  const last = (path: SymbolNode[]) => path[path.length - 1] as SymbolNode;
  const score = (path: SymbolNode[]) => (last(path).kind === identity.kind ? 1 : 0);
  return candidates.sort((a, b) => score(b) - score(a) || span(last(b).range) - span(last(a).range))[0];
}

function span(range: SymbolNode["range"]): number {
  return (range.end.line - range.start.line) * 100_000 + (range.end.character - range.start.character);
}
