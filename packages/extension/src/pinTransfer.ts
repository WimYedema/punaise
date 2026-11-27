import * as vscode from "vscode";
import { parsePins, serializePins, type PinStore } from "@punaise/core";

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
  if (!parsed.ok) return parsed.error;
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

/** Punaise: Copy Pins as JSON. */
export async function copyPinsAsJson(store: PinStore): Promise<void> {
  const pins = store.list();
  if (pins.length === 0) return void vscode.window.showInformationMessage("Punaise: there are no pins to copy.");
  await vscode.env.clipboard.writeText(serializePins(pins));
  vscode.window.setStatusBarMessage(`Punaise: copied ${count(pins.length)} as JSON`, 3000);
}

/** Punaise: Export Pins to File… */
export async function exportPinsToFile(store: PinStore): Promise<void> {
  const pins = store.list();
  if (pins.length === 0) return void vscode.window.showInformationMessage("Punaise: there are no pins to export.");
  const folder = vscode.workspace.workspaceFolders?.[0]?.uri;
  const uri = await vscode.window.showSaveDialog({
    defaultUri: folder && vscode.Uri.joinPath(folder, "punaise-pins.json"),
    filters: { JSON: ["json"] },
    saveLabel: "Export Pins",
  });
  if (!uri) return;
  await vscode.workspace.fs.writeFile(uri, new TextEncoder().encode(serializePins(pins)));
  void vscode.window.showInformationMessage(`Punaise: exported ${count(pins.length)} to ${vscode.workspace.asRelativePath(uri)}.`);
}

/** Punaise: Import Pins… from the clipboard or a file. */
export async function importPins(store: PinStore): Promise<ImportResult | undefined> {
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
  const result = importPinsText(store, text);
  if (typeof result === "string") {
    void vscode.window.showErrorMessage(`Punaise: could not import pins. ${result} Nothing was changed.`);
    return undefined;
  }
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
