import * as vscode from "vscode";
import { parsePins, serializePins, type ParseResult, type PinStore, type ThemeLabel, type ThemeSet } from "@punaise/core";

export interface ImportResult {
  added: number;
  /** Pins that were already pinned and so not added again. */
  duplicates: number;
  /** Pins of types this version does not support. */
  skipped: number;
}

/** Adds pins from exported JSON after the existing ones. Returns an error message for invalid input, which changes nothing. */
export function importPinsText(store: PinStore, text: string): ImportResult | string {
  const parsed = parsePins(text);
  return parsed.ok ? addPins(store, parsed) : parsed.error;
}

/** Imports exported JSON as a new theme named as in the file, or into the current theme. */
export function importIntoTheme(themes: ThemeSet, text: string, asNew: boolean): ImportResult | string {
  const parsed = parsePins(text);
  if (!parsed.ok) return parsed.error;
  if (asNew) themes.create(importedName(parsed), parsed.description);
  return addPins(themes.pins, parsed);
}

const importedName = (label: ThemeLabel) => label.name ?? "Imported";

function addPins(store: PinStore, parsed: Extract<ParseResult, { ok: true }>): ImportResult {
  const result: ImportResult = { added: 0, duplicates: 0, skipped: parsed.skipped };
  for (const pin of parsed.pins) {
    const { pin: added, added: isNew } = store.add({ path: pin.path, symbol: pin.symbol });
    if (!isNew) {
      result.duplicates++;
      continue;
    }
    if (pin.note !== undefined) store.setNote(added.id, pin.note);
    result.added++;
  }
  return result;
}

/** Punaise: Copy Pins as JSON, for the current theme, with its name and description. */
export async function copyPinsAsJson(themes: ThemeSet): Promise<void> {
  const pins = themes.pins.list();
  if (pins.length === 0) return void vscode.window.showInformationMessage("Punaise: there are no pins to copy.");
  await vscode.env.clipboard.writeText(serializePins(pins, themes.current()));
  vscode.window.setStatusBarMessage(`Punaise: copied ${count(pins.length)} as JSON`, 3000);
}

/** Punaise: Export Pins to File… */
export async function exportPinsToFile(themes: ThemeSet): Promise<void> {
  const pins = themes.pins.list();
  if (pins.length === 0) return void vscode.window.showInformationMessage("Punaise: there are no pins to export.");
  const folder = vscode.workspace.workspaceFolders?.[0]?.uri;
  const uri = await vscode.window.showSaveDialog({
    defaultUri: folder && vscode.Uri.joinPath(folder, `${themes.current().id}.json`),
    filters: { JSON: ["json"] },
    saveLabel: "Export Pins",
  });
  if (!uri) return;
  await vscode.workspace.fs.writeFile(uri, new TextEncoder().encode(serializePins(pins, themes.current())));
  void vscode.window.showInformationMessage(`Punaise: exported ${count(pins.length)} to ${vscode.workspace.asRelativePath(uri)}.`);
}

/** Punaise: Import Pins… from the clipboard or a file, as a new theme or into the current one. */
export async function importPins(themes: ThemeSet): Promise<ImportResult | undefined> {
  const choice = await vscode.window.showQuickPick(
    [
      { label: "From clipboard", source: "clipboard" as const },
      { label: "From file…", source: "file" as const },
    ],
    { placeHolder: "Import pins exported from Punaise" },
  );
  if (!choice) return undefined;
  let text: string;
  if (choice.source === "clipboard") {
    text = await vscode.env.clipboard.readText();
  } else {
    const [uri] = (await vscode.window.showOpenDialog({ canSelectMany: false, filters: { JSON: ["json"] }, openLabel: "Import Pins" })) ?? [];
    if (!uri) return undefined;
    text = new TextDecoder().decode(await vscode.workspace.fs.readFile(uri));
  }
  const parsed = parsePins(text);
  if (!parsed.ok) {
    void vscode.window.showErrorMessage(`Punaise: could not import pins. ${parsed.error} Nothing was changed.`);
    return undefined;
  }
  const name = importedName(parsed);
  const destination = await vscode.window.showQuickPick(
    [
      { label: `As a new theme "${name}"`, asNew: true },
      { label: `Into the current theme "${themes.current().name}"`, asNew: false },
    ],
    { placeHolder: "Where should the imported pins go?" },
  );
  if (!destination) return undefined;
  const result = importIntoTheme(themes, text, destination.asNew);
  if (typeof result === "string") return undefined;
  void vscode.window.showInformationMessage(describe(result));
  return result;
}

function describe({ added, duplicates, skipped }: ImportResult): string {
  const parts = [`imported ${count(added)}`];
  if (duplicates > 0) parts.push(`${duplicates} already pinned`);
  if (skipped > 0) parts.push(`${skipped} of a type this version cannot show`);
  return `Punaise: ${parts.join("; ")}.`;
}

const count = (n: number) => `${n} pin${n === 1 ? "" : "s"}`;
