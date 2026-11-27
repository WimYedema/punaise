import type { SymbolPin } from "./pin.js";
import { parsePinFile, toPinFile } from "./pinFile.js";
import type { PinStore } from "./pinStore.js";

/** Id of the theme that always exists and takes pins when no other theme is chosen. */
export const SCRATCH_ID = "scratch";

export interface ThemeInfo {
  /** Stable for the theme's life; renaming does not change it. */
  id: string;
  name: string;
  description?: string;
}

/** A theme as saved in workspace state. Pins have the theme-file shape; `expanded` lists open card ids. */
export interface StoredTheme extends ThemeInfo {
  pins: SymbolPin[];
  expanded: string[];
}

export interface ThemesFile {
  version: 1;
  current: string;
  themes: StoredTheme[];
}

interface Theme extends ThemeInfo {
  /** The theme's pins while it is not current; the current theme's pins live in the store. */
  pins: SymbolPin[];
  expanded: Set<string>;
}

/** What `delete` removed, for `undoDelete`. */
export interface DeletedTheme {
  readonly theme: Theme;
  readonly index: number;
  readonly wasCurrent: boolean;
}

/**
 * Named personal themes. The current theme's pins are the shared `PinStore`, so everything that
 * acts on "the pins" acts on the current theme; switching swaps the store's contents.
 */
export class ThemeSet {
  private active = scratch();
  private themes: Theme[] = [this.active];
  private readonly listeners = new Set<() => void>();

  constructor(readonly pins: PinStore) {}

  /** Calls `listener` after every theme change, including opened or closed cards. Pin changes come from the store. */
  onChange(listener: () => void): () => void {
    this.listeners.add(listener);
    return () => this.listeners.delete(listener);
  }

  current(): ThemeInfo {
    return info(this.active);
  }

  list(): ThemeInfo[] {
    return this.themes.map(info);
  }

  /** The current theme's open cards. */
  expanded(): ReadonlySet<string> {
    return this.active.expanded;
  }

  setExpanded(pinId: string, open: boolean): void {
    const expanded = this.active.expanded;
    if (expanded.has(pinId) === open) return;
    if (open) expanded.add(pinId);
    else expanded.delete(pinId);
    this.changed();
  }

  /** Makes another theme current. Returns false when no theme has this id. */
  switchTo(id: string): boolean {
    const next = this.themes.find((theme) => theme.id === id);
    if (!next) return false;
    if (next === this.active) return true;
    this.active.pins = [...this.pins.list()];
    this.active = next;
    this.pins.restore(next.pins);
    this.changed();
    return true;
  }

  /** Adds an empty theme after the others and makes it current. */
  create(name: string, description?: string): ThemeInfo {
    const theme: Theme = { id: this.uniqueId(slug(name)), name: name.trim(), pins: [], expanded: new Set() };
    setDescription(theme, description);
    this.themes.push(theme);
    this.switchTo(theme.id);
    return info(theme);
  }

  /** Changes a theme's name and description. Returns false when no theme has this id. */
  rename(id: string, name: string, description?: string): boolean {
    const theme = this.themes.find((t) => t.id === id);
    if (!theme) return false;
    theme.name = name.trim();
    setDescription(theme, description);
    this.changed();
    return true;
  }

  /** Removes a theme, switching to Scratch if it was current. Scratch cannot be deleted. */
  delete(id: string): DeletedTheme | undefined {
    const index = this.themes.findIndex((theme) => theme.id === id);
    if (index === -1 || id === SCRATCH_ID) return undefined;
    const wasCurrent = id === this.active.id;
    if (wasCurrent) this.switchTo(SCRATCH_ID);
    const [theme] = this.themes.splice(index, 1) as [Theme];
    this.changed();
    return { theme, index, wasCurrent };
  }

  /** Puts a deleted theme back in its place, current again if it was. */
  undoDelete({ theme, index, wasCurrent }: DeletedTheme): void {
    if (this.themes.some((t) => t.id === theme.id)) return;
    this.themes.splice(Math.min(index, this.themes.length), 0, theme);
    if (wasCurrent) this.switchTo(theme.id);
    this.changed();
  }

  /** The saved form: identity only, and open cards only for pins that still exist. */
  toFile(): ThemesFile {
    return {
      version: 1,
      current: this.active.id,
      themes: this.themes.map((theme) => {
        const pins = toPinFile(theme === this.active ? this.pins.list() : theme.pins).pins;
        const expanded = pins.filter((pin) => theme.expanded.has(pin.id)).map((pin) => pin.id);
        return { ...info(theme), pins, expanded };
      }),
    };
  }

  /** Replaces all themes with saved ones. Returns a message, and changes nothing, when they cannot be read. */
  load(value: unknown): string | undefined {
    if (!isObject(value) || value.version !== 1 || !Array.isArray(value.themes)) return "The saved themes are not in a format this version reads.";
    const themes: Theme[] = [];
    for (const raw of value.themes) {
      if (!isObject(raw) || typeof raw.id !== "string" || typeof raw.name !== "string") return "A saved theme has no id or name.";
      const parsed = parsePinFile({ version: 1, pins: raw.pins });
      if (!parsed.ok) return `Theme "${raw.name}": ${parsed.error}`;
      const expanded = Array.isArray(raw.expanded) ? raw.expanded.filter((id): id is string => typeof id === "string") : [];
      const theme: Theme = { id: raw.id, name: raw.name, pins: parsed.pins, expanded: new Set(expanded) };
      setDescription(theme, typeof raw.description === "string" ? raw.description : undefined);
      if (!themes.some((t) => t.id === theme.id)) themes.push(theme);
    }
    const fallback = themes.find((theme) => theme.id === SCRATCH_ID) ?? scratch();
    if (!themes.includes(fallback)) themes.unshift(fallback);
    const current = themes.find((theme) => theme.id === value.current) ?? fallback;
    this.themes = themes;
    this.active = current;
    this.pins.restore(current.pins);
    this.changed();
    return undefined;
  }

  private changed(): void {
    for (const listener of this.listeners) listener();
  }

  private uniqueId(base: string): string {
    let id = base;
    for (let n = 2; this.themes.some((theme) => theme.id === id); n++) id = `${base}-${n}`;
    return id;
  }
}

function scratch(): Theme {
  return { id: SCRATCH_ID, name: "Scratch", pins: [], expanded: new Set() };
}

function info({ id, name, description }: Theme): ThemeInfo {
  return description === undefined ? { id, name } : { id, name, description };
}

function setDescription(theme: Theme, description: string | undefined): void {
  const text = description?.trim();
  if (text) theme.description = text;
  else delete theme.description;
}

/** Kebab-case id from a theme name, e.g. `simulation-execution`. */
function slug(name: string): string {
  return name.toLowerCase().match(/[a-z0-9]+/g)?.join("-") ?? "theme";
}

function isObject(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}
