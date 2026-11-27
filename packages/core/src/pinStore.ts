import { isSameSymbol, normalizeNote, type SymbolPin, type SymbolTarget } from "./pin.js";

export interface AddResult {
  pin: SymbolPin;
  /** False when the symbol was already pinned; `pin` is then the existing pin. */
  added: boolean;
}

/** In-memory, ordered list of symbol pins. New pins go to the end. */
export class PinStore {
  private pins: SymbolPin[] = [];
  private readonly listeners = new Set<() => void>();

  /** Calls `listener` after every change; returns an unsubscribe function. */
  onChange(listener: () => void): () => void {
    this.listeners.add(listener);
    return () => this.listeners.delete(listener);
  }

  /** Replaces all pins with previously saved ones, keeping their ids and order. */
  restore(pins: readonly SymbolPin[]): void {
    this.pins = pins.map((pin) => ({ ...pin, symbol: { ...pin.symbol, container: [...pin.symbol.container] } }));
    this.changed();
  }

  /** Removes every pin and returns them, in order, so the caller can offer undo. */
  clear(): SymbolPin[] {
    const removed = this.pins;
    this.pins = [];
    if (removed.length > 0) this.changed();
    return removed;
  }

  add(target: SymbolTarget): AddResult {
    const existing = this.pins.find((pin) => isSameSymbol(pin, target));
    if (existing) return { pin: existing, added: false };
    const pin: SymbolPin = {
      id: this.uniqueId(baseId(target)),
      type: "symbol",
      path: target.path,
      symbol: { ...target.symbol, container: [...target.symbol.container] },
    };
    this.pins.push(pin);
    this.changed();
    return { pin, added: true };
  }

  /** Returns false when no pin has this id. */
  remove(id: string): boolean {
    const index = this.pins.findIndex((pin) => pin.id === id);
    if (index === -1) return false;
    this.pins.splice(index, 1);
    this.changed();
    return true;
  }

  /** Moves a pin to position `to` in the order (clamped to the list), keeping its id. Returns false when no pin has this id. */
  move(id: string, to: number): boolean {
    const from = this.pins.findIndex((pin) => pin.id === id);
    if (from === -1) return false;
    const index = Math.max(0, Math.min(Math.trunc(to), this.pins.length - 1));
    if (index === from) return true;
    const [pin] = this.pins.splice(from, 1) as [SymbolPin];
    this.pins.splice(index, 0, pin);
    this.changed();
    return true;
  }

  /** Sets a pin's note, normalized; an empty note removes it. Returns false when no pin has this id. */
  setNote(id: string, text: string): boolean {
    const pin = this.pins.find((p) => p.id === id);
    if (!pin) return false;
    const note = normalizeNote(text);
    if (note === pin.note) return true;
    if (note === undefined) delete pin.note;
    else pin.note = note;
    this.changed();
    return true;
  }

  /** The pins in display order. The returned array is a copy. */
  list(): readonly SymbolPin[] {
    return [...this.pins];
  }

  private changed(): void {
    for (const listener of this.listeners) listener();
  }

  private uniqueId(base: string): string {
    let id = base;
    for (let n = 2; this.pins.some((pin) => pin.id === id); n++) id = `${base}-${n}`;
    return id;
  }
}

/** Kebab-case id from the container chain and name, e.g. `simulation-service-run`. */
export function baseId(target: SymbolTarget): string {
  const words = [...target.symbol.container, target.symbol.name]
    .join(" ")
    .replace(/([a-z0-9])([A-Z])/g, "$1 $2")
    .toLowerCase()
    .match(/[a-z0-9]+/g);
  return words?.join("-") ?? "pin";
}
