import { SYMBOL_KINDS, normalizeNote, type SymbolIdentity, type SymbolKind, type SymbolPin } from "./pin.js";

/** The stored and exported form of a pin set: the same shape as a theme file in docs/design.md. */
export interface PinFile extends ThemeLabel {
  version: 1;
  pins: SymbolPin[];
}

/** The name and description a theme is exported with. Both are optional in a file. */
export interface ThemeLabel {
  name?: string;
  description?: string;
}

export type ParseResult = ({ ok: true; pins: SymbolPin[]; skipped: number } & ThemeLabel) | { ok: false; error: string };

/** Builds the file form, copying only identity fields, so nothing derived (such as code) is ever stored. */
export function toPinFile(pins: readonly SymbolPin[], label: ThemeLabel = {}): PinFile {
  return {
    version: 1,
    ...(label.name !== undefined && { name: label.name }),
    ...(label.description !== undefined && { description: label.description }),
    pins: pins.map((pin) => {
      const { name, kind, container, fingerprint } = pin.symbol;
      const symbol: SymbolIdentity = { name, kind, container: [...container] };
      if (fingerprint !== undefined) symbol.fingerprint = fingerprint;
      const stored: SymbolPin = { id: pin.id, type: "symbol", path: pin.path, symbol };
      const note = pin.note === undefined ? undefined : normalizeNote(pin.note);
      if (note !== undefined) stored.note = note;
      return stored;
    }),
  };
}

export function serializePins(pins: readonly SymbolPin[], label?: ThemeLabel): string {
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
  const pins: SymbolPin[] = [];
  let skipped = 0;
  for (const [index, raw] of value.pins.entries()) {
    if (isObject(raw) && raw.type !== "symbol" && typeof raw.type === "string") {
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

/** A valid symbol pin, or a description of what is wrong with it. */
function parsePin(raw: unknown): SymbolPin | string {
  if (!isObject(raw)) return "expected an object.";
  if (typeof raw.id !== "string" || raw.id === "") return "`id` must be a non-empty string.";
  if (typeof raw.path !== "string" || raw.path === "") return "`path` must be a non-empty string.";
  const symbol = raw.symbol;
  if (!isObject(symbol)) return "`symbol` must be an object.";
  if (typeof symbol.name !== "string" || symbol.name === "") return "`symbol.name` must be a non-empty string.";
  if (!isSymbolKind(symbol.kind)) return `\`symbol.kind\` ${JSON.stringify(symbol.kind)} is not a known symbol kind.`;
  const container = symbol.container;
  if (!Array.isArray(container) || !container.every((name) => typeof name === "string")) return "`symbol.container` must be an array of strings.";
  if (symbol.fingerprint !== undefined && typeof symbol.fingerprint !== "string") return "`symbol.fingerprint` must be a string.";
  if (raw.note !== undefined && typeof raw.note !== "string") return "`note` must be a string.";
  const identity: SymbolIdentity = { name: symbol.name, kind: symbol.kind, container: [...container] };
  if (typeof symbol.fingerprint === "string") identity.fingerprint = symbol.fingerprint;
  const pin: SymbolPin = { id: raw.id, type: "symbol", path: raw.path, symbol: identity };
  const note = typeof raw.note === "string" ? normalizeNote(raw.note) : undefined;
  if (note !== undefined) pin.note = note;
  return pin;
}

function isObject(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

function isSymbolKind(value: unknown): value is SymbolKind {
  return typeof value === "string" && (SYMBOL_KINDS as readonly string[]).includes(value);
}
