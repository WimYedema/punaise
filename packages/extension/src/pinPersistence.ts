import type * as vscode from "vscode";
import { parsePinFile, type PinStore, type ThemeSet } from "@punaise/core";

/** Key of the single pin set saved by 0.2.0, read once to fill Scratch. */
export const PINS_KEY = "punaise.pins";
/** Key of the personal themes in the workspace's `workspaceState`. */
export const THEMES_KEY = "punaise.themes";

/** Loads the workspace's saved pins into the store. Returns a message when they could not be read. */
export function restorePins(store: PinStore, state: vscode.Memento): string | undefined {
  const saved = state.get<unknown>(PINS_KEY);
  if (saved === undefined) return undefined;
  const result = parsePinFile(saved);
  if (!result.ok) return result.error;
  store.restore(result.pins);
  return undefined;
}

/** Loads the saved themes; without any, pins saved by 0.2.0 become Scratch. Returns a message when they could not be read. */
export function restoreThemes(themes: ThemeSet, state: vscode.Memento): string | undefined {
  const saved = state.get<unknown>(THEMES_KEY);
  return saved === undefined ? restorePins(themes.pins, state) : themes.load(saved);
}

/** Saves all themes (identity only, never code) after every pin or theme change. */
export function saveThemesOnChange(themes: ThemeSet, state: vscode.Memento): vscode.Disposable {
  const save = () => void state.update(THEMES_KEY, themes.toFile());
  const unsubscribe = [themes.pins.onChange(save), themes.onChange(save)];
  return { dispose: () => unsubscribe.forEach((u) => u()) };
}
