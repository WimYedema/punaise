import { SYMBOL_KINDS, normalizeNote, type Pin, type SelectionPin, type SymbolIdentity, type SymbolKind, type SymbolPin } from "./pin.js";

/** The stored and exported form of a pin set: the same shape as a theme file in docs/design.md. */
export interface PinFile extends ThemeLabel {
  version: 1;
  pins: Pin[];
}

/** The name and description a theme is exported with. Both are optional in a file. */
export interface ThemeLabel {
  name?: string;
  description?: string;
}

export type ParseResult = ({ ok: true; pins: Pin[]; skipped: number } & ThemeLabel) | { ok: false; error: string };

/** Builds the file form, copying only identity fields, so nothing derived (such as code) is ever stored. */
export function toPinFile(pins: readonly Pin[], label: ThemeLabel = {}): PinFile {
  return {
    version: 1,
    ...(label.name !== undefined && { name: label.name }),
    ...(label.description !== undefined && { description: label.description }),
    pins: pins.map((pin) => {
      const stored: Pin = pin.type === "symbol" ? storedSymbolPin(pin) : storedSelectionPin(pin);
      const note = pin.note === undefined ? undefined : normalizeNote(pin.note);
      if (note !== undefined) stored.note = note;
      return stored;
    }),
  };
}

function storedSymbolPin(pin: SymbolPin): SymbolPin {
  const { name, kind, container, fingerprint } = pin.symbol;
  const symbol: SymbolIdentity = { name, kind, container: [...container] };
  if (fingerprint !== undefined) symbol.fingerprint = fingerprint;
  return { id: pin.id, type: "symbol", path: pin.path, symbol };
}

function storedSelectionPin(pin: SelectionPin): SelectionPin {
  const stored: SelectionPin = { id: pin.id, type: "selection", path: pin.path, ...storedPlace(pin) };
  if (pin.confirmed) stored.confirmed = storedPlace(pin.confirmed);
  return stored;
}

function storedPlace(place: Pick<SelectionPin, "anchor" | "hashes">): Pick<SelectionPin, "anchor" | "hashes"> {
  const { container, startLine, endLine } = place.anchor;
  const { selection, before, after } = place.hashes;
  return { anchor: { container: [...container], startLine, endLine }, hashes: { selection, before, after } };
}

export function serializePins(pins: readonly Pin[], label?: ThemeLabel): string {
  return JSON.stringify(toPinFile(pins, label), null, 2) + "\n";
}

/** Parses exported JSON text. See `parsePinFile` for what is accepted. */
export function parsePins(text: string): ParseResult {
  let value: unknown;
  try {
    value = JSON.parse(text);
  } catch {
    return { ok: false, error: "This is not valid JSON." };
  }
  return parsePinFile(value);
}

/**
 * Checks a parsed pin file. Unknown fields are ignored and pins of types this version does not
 * support (such as Markdown or note pins) are skipped and counted; anything else that is wrong
 * rejects the whole file, so a partial import never happens.
 */
export function parsePinFile(value: unknown): ParseResult {
  if (!isObject(value)) return { ok: false, error: "Expected a JSON object with `version` and `pins`." };
  if (value.version !== 1) return { ok: false, error: `Unsupported version ${JSON.stringify(value.version)}; this version of Punaise reads version 1.` };
  if (!Array.isArray(value.pins)) return { ok: false, error: "Expected `pins` to be an array." };
  const pins: Pin[] = [];
  let skipped = 0;
  for (const [index, raw] of value.pins.entries()) {
    if (isObject(raw) && raw.type !== "symbol" && raw.type !== "selection" && typeof raw.type === "string") {
      skipped++;
      continue;
    }
    const pin = parsePin(raw);
    if (typeof pin === "string") return { ok: false, error: `Pin ${index + 1}: ${pin}` };
    pins.push(pin);
  }
  const result: Extract<ParseResult, { ok: true }> = { ok: true, pins, skipped };
  if (typeof value.name === "string" && value.name.trim() !== "") result.name = value.name.trim();
  if (typeof value.description === "string" && value.description.trim() !== "") result.description = value.description.trim();
  return result;
}

/** A valid symbol or selection pin, or a description of what is wrong with it. */
function parsePin(raw: unknown): Pin | string {
  if (!isObject(raw)) return "expected an object.";
  if (typeof raw.id !== "string" || raw.id === "") return "`id` must be a non-empty string.";
  if (typeof raw.path !== "string" || raw.path === "") return "`path` must be a non-empty string.";
  if (raw.note !== undefined && typeof raw.note !== "string") return "`note` must be a string.";
  const pin = raw.type === "selection" ? parseSelection(raw, raw.id, raw.path) : parseSymbol(raw, raw.id, raw.path);
  if (typeof pin === "string") return pin;
  const note = typeof raw.note === "string" ? normalizeNote(raw.note) : undefined;
  if (note !== undefined) pin.note = note;
  return pin;
}

function parseSelection(raw: Record<string, unknown>, id: string, path: string): SelectionPin | string {
  const place = parsePlace(raw);
  if (typeof place === "string") return place;
  const pin: SelectionPin = { id, type: "selection", path, ...place };
  if (raw.confirmed !== undefined) {
    const confirmed = isObject(raw.confirmed) ? parsePlace(raw.confirmed) : "expected an object.";
    if (typeof confirmed === "string") return `\`confirmed\`: ${confirmed}`;
    pin.confirmed = confirmed;
  }
  return pin;
}

/** The `anchor` and `hashes` of a selection pin, or of its `confirmed` place. */
function parsePlace(raw: Record<string, unknown>): Pick<SelectionPin, "anchor" | "hashes"> | string {
  const { anchor, hashes } = raw;
  if (!isObject(anchor)) return "`anchor` must be an object.";
  if (!isStringArray(anchor.container)) return "`anchor.container` must be an array of strings.";
  const { startLine, endLine } = anchor;
  if (!isLine(startLine) || !isLine(endLine) || endLine < startLine) return "`anchor.startLine` and `anchor.endLine` must be line numbers, with the end not before the start.";
  if (!isObject(hashes) || ![hashes.selection, hashes.before, hashes.after].every((h) => typeof h === "string" && h !== "")) {
    return "`hashes` must have non-empty `selection`, `before` and `after` strings.";
  }
  return {
    anchor: { container: [...anchor.container], startLine, endLine },
    hashes: { selection: String(hashes.selection), before: String(hashes.before), after: String(hashes.after) },
  };
}

function parseSymbol(raw: Record<string, unknown>, id: string, path: string): SymbolPin | string {
  const symbol = raw.symbol;
  if (!isObject(symbol)) return "`symbol` must be an object.";
  if (typeof symbol.name !== "string" || symbol.name === "") return "`symbol.name` must be a non-empty string.";
  if (!isSymbolKind(symbol.kind)) return `\`symbol.kind\` ${JSON.stringify(symbol.kind)} is not a known symbol kind.`;
  const container = symbol.container;
  if (!isStringArray(container)) return "`symbol.container` must be an array of strings.";
  if (symbol.fingerprint !== undefined && typeof symbol.fingerprint !== "string") return "`symbol.fingerprint` must be a string.";
  const identity: SymbolIdentity = { name: symbol.name, kind: symbol.kind, container: [...container] };
  if (typeof symbol.fingerprint === "string") identity.fingerprint = symbol.fingerprint;
  return { id, type: "symbol", path, symbol: identity };
}

const isStringArray = (value: unknown): value is string[] => Array.isArray(value) && value.every((item) => typeof item === "string");
const isLine = (value: unknown): value is number => Number.isInteger(value) && (value as number) >= 0;

function isObject(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

function isSymbolKind(value: unknown): value is SymbolKind {
  return typeof value === "string" && (SYMBOL_KINDS as readonly string[]).includes(value);
}
