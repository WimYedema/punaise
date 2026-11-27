import type * as vscode from "vscode";
import { parsePinFile, toPinFile, type PinStore } from "@punaise/core";

/** Key of the pin set in the workspace's `workspaceState`. */
export const PINS_KEY = "punaise.pins";

/** Loads the workspace's saved pins into the store. Returns a message when they could not be read. */
export function restorePins(store: PinStore, state: vscode.Memento): string | undefined {
  const saved = state.get<unknown>(PINS_KEY);
  if (saved === undefined) return undefined;
  const result = parsePinFile(saved);
  if (!result.ok) return result.error;
  store.restore(result.pins);
  return undefined;
}

/** Saves the pin set (identity only, never code) after every change. */
export function savePinsOnChange(store: PinStore, state: vscode.Memento): vscode.Disposable {
  const unsubscribe = store.onChange(() => void state.update(PINS_KEY, toPinFile(store.list())));
  return { dispose: unsubscribe };
}
