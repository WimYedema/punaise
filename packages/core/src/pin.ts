/** Symbol kinds as language servers report them, in lowerCamelCase (LSP `SymbolKind` names). */
export const SYMBOL_KINDS = [
  "file", "module", "namespace", "package", "class", "method", "property", "field",
  "constructor", "enum", "interface", "function", "variable", "constant", "string",
  "number", "boolean", "array", "object", "key", "null", "enumMember", "struct",
  "event", "operator", "typeParameter",
] as const;

export type SymbolKind = (typeof SYMBOL_KINDS)[number];

/** How a symbol is found again: by name and enclosing symbols, never by position. */
export interface SymbolIdentity {
  /** The name exactly as the language server reports it, e.g. `run` or `(get) size`. */
  name: string;
  kind: SymbolKind;
  /** Enclosing symbol names, outermost first. Empty for a top-level symbol. */
  container: string[];
  /** Optional hash of the symbol's body, written by the extension. Not part of identity. */
  fingerprint?: string;
}

/** A pin on a symbol. Field names follow the theme format in docs/design.md. */
export interface SymbolPin {
  /** Stable within a set of pins, so diffs stay readable when pins are reordered. */
  id: string;
  type: "symbol";
  /** Workspace-relative path hint, with forward slashes. */
  path: string;
  symbol: SymbolIdentity;
  /** Optional short line of the developer's reasoning; see `normalizeNote`. */
  note?: string;
}

/** Where a selection pin's lines were: the innermost enclosing symbol, or the file, plus offsets from its first line. */
export interface SelectionAnchor {
  /** The enclosing symbol as a full chain of names, outermost first. Empty anchors to the file. */
  container: string[];
  /** Zero-based and inclusive, counted from the anchor's first line. */
  startLine: number;
  endLine: number;
}

/** Hashes of what a selection pin's lines were, never the code itself (decision D-7). */
export interface SelectionHashes {
  selection: string;
  /** The nearest non-blank lines before and after the selection. */
  before: string;
  after: string;
}

/** A pin on a range of whole lines. Field names follow the format in docs/design.md. */
export interface SelectionPin {
  id: string;
  type: "selection";
  path: string;
  anchor: SelectionAnchor;
  hashes: SelectionHashes;
  /** Where the lines were last pinned or confirmed, kept after they were followed elsewhere until the user confirms the move. */
  confirmed?: { anchor: SelectionAnchor; hashes: SelectionHashes };
  note?: string;
}

export type Pin = SymbolPin | SelectionPin;

/** Longest note kept, in characters. */
export const NOTE_MAX_LENGTH = 200;

/** A note as stored: one trimmed line of at most 200 characters, or undefined when empty. */
export function normalizeNote(text: string): string | undefined {
  const line = text.replace(/\s+/g, " ").trim().slice(0, NOTE_MAX_LENGTH).trim();
  return line === "" ? undefined : line;
}

/** What is needed to pin a symbol; the store assigns the id. */
export interface SymbolTarget {
  path: string;
  symbol: SymbolIdentity;
}

/** What is needed to pin a selection; the store assigns the id. */
export interface SelectionTarget {
  path: string;
  anchor: SelectionAnchor;
  hashes: SelectionHashes;
}

export type PinTarget = SymbolTarget | SelectionTarget;

export const isSymbolTarget = (target: PinTarget): target is SymbolTarget => "symbol" in target;

/** True when two targets pin the same thing: the same symbol, or the same lines with the same content. */
export function isSamePin(a: PinTarget, b: PinTarget): boolean {
  if (isSymbolTarget(a) || isSymbolTarget(b)) return isSameSymbol(a, b);
  return (
    a.path === b.path &&
    sameNames(a.anchor.container, b.anchor.container) &&
    a.anchor.startLine === b.anchor.startLine &&
    a.anchor.endLine === b.anchor.endLine &&
    a.hashes.selection === b.hashes.selection
  );
}

/**
 * True when two targets point at the same symbol: same path, name, container chain and kind.
 * Kind counts here because it is what separates otherwise identical symbols (decision D-6).
 */
export function isSameSymbol(a: PinTarget, b: PinTarget): boolean {
  if (!isSymbolTarget(a) || !isSymbolTarget(b)) return false;
  return (
    a.path === b.path &&
    a.symbol.name === b.symbol.name &&
    a.symbol.kind === b.symbol.kind &&
    sameNames(a.symbol.container, b.symbol.container)
  );
}

const sameNames = (a: readonly string[], b: readonly string[]) => a.length === b.length && a.every((name, i) => name === b[i]);
