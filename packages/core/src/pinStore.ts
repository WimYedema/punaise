import { isSamePin, isSymbolTarget, normalizeNote, type Pin, type PinTarget, type SelectionAnchor, type SelectionPin, type SelectionTarget } from "./pin.js";

const sameAnchor = (a: SelectionAnchor, b: SelectionAnchor) =>
  a.startLine === b.startLine && a.endLine === b.endLine && a.container.join("\0") === b.container.join("\0");

export interface AddResult {
  pin: Pin;
  /** False when the symbol or selection was already pinned; `pin` is then the existing pin. */
  added: boolean;
}

/** In-memory, ordered list of pins. New pins go to the end. */
export class PinStore {
  private pins: Pin[] = [];
  private readonly listeners = new Set<() => void>();

  /** Calls `listener` after every change; returns an unsubscribe function. */
  onChange(listener: () => void): () => void {
    this.listeners.add(listener);
    return () => this.listeners.delete(listener);
  }

  /** Replaces all pins with previously saved ones, keeping their ids and order. */
  restore(pins: readonly Pin[]): void {
    this.pins = structuredClone([...pins]);
    this.changed();
  }

  /** Removes every pin and returns them, in order, so the caller can offer undo. */
  clear(): Pin[] {
    const removed = this.pins;
    this.pins = [];
    if (removed.length > 0) this.changed();
    return removed;
  }

  /** Pins a symbol or a selection; only the target's identity fields are kept. */
  add(target: PinTarget): AddResult {
    const existing = this.pins.find((pin) => isSamePin(pin, target));
    if (existing) return { pin: existing, added: false };
    const id = this.uniqueId(baseId(target));
    const pin: Pin = isSymbolTarget(target)
      ? { id, type: "symbol", path: target.path, symbol: structuredClone(target.symbol) }
      : { id, type: "selection", path: target.path, anchor: structuredClone(target.anchor), hashes: { ...target.hashes } };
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
    const [pin] = this.pins.splice(from, 1) as [Pin];
    this.pins.splice(index, 0, pin);
    this.changed();
    return true;
  }

  /**
   * Updates where a selection pin's lines are, after they were followed. A changed anchor keeps the
   * previous one as `confirmed` until the user confirms the move; moving back clears it.
   * Returns false when no selection pin has this id.
   */
  reanchor(id: string, target: Omit<SelectionTarget, "path">): boolean {
    const pin = this.selection(id);
    if (!pin) return false;
    if (!pin.confirmed && !sameAnchor(pin.anchor, target.anchor)) pin.confirmed = { anchor: pin.anchor, hashes: pin.hashes };
    else if (pin.confirmed && sameAnchor(pin.confirmed.anchor, target.anchor)) delete pin.confirmed;
    pin.anchor = structuredClone(target.anchor);
    pin.hashes = { ...target.hashes };
    this.changed();
    return true;
  }

  /** Pins a selection pin to new lines chosen by the user, confirming them. Returns false when no selection pin has this id. */
  repin(id: string, target: Omit<SelectionTarget, "path">): boolean {
    const pin = this.selection(id);
    if (!pin) return false;
    delete pin.confirmed;
    pin.anchor = structuredClone(target.anchor);
    pin.hashes = { ...target.hashes };
    this.changed();
    return true;
  }

  /** Accepts where a followed selection pin is now. Returns false when there was nothing to confirm. */
  confirm(id: string): boolean {
    const pin = this.selection(id);
    if (!pin?.confirmed) return false;
    delete pin.confirmed;
    this.changed();
    return true;
  }

  private selection(id: string): SelectionPin | undefined {
    const pin = this.pins.find((p) => p.id === id);
    return pin?.type === "selection" ? pin : undefined;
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
  list(): readonly Pin[] {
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

/** Kebab-case id from the container chain and name, e.g. `simulation-service-run`, or `simulation-service-run-selection`. */
export function baseId(target: PinTarget): string {
  const names = isSymbolTarget(target)
    ? [...target.symbol.container, target.symbol.name]
    : [...(target.anchor.container.length > 0 ? target.anchor.container : [target.path.split("/").at(-1) ?? ""]), "selection"];
  const words = names
    .join(" ")
    .replace(/([a-z0-9])([A-Z])/g, "$1 $2")
    .toLowerCase()
    .match(/[a-z0-9]+/g);
  return words?.join("-") ?? "pin";
}
