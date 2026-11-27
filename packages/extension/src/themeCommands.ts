import * as vscode from "vscode";
import { SCRATCH_ID, type ThemeSet } from "@punaise/core";

/** Asks for a line of text; undefined when cancelled. */
export type Ask = (options: vscode.InputBoxOptions) => Thenable<string | undefined>;
/** Shows a notification with one action; resolves to the action when it is chosen. */
export type Notify = (message: string, action: string) => Thenable<string | undefined>;

const askInput: Ask = (options) => vscode.window.showInputBox(options);
const notify: Notify = (message, action) => vscode.window.showInformationMessage(message, action);
const required = (value: string) => (value.trim() === "" ? "A theme needs a name." : undefined);

/** Punaise: Switch Theme…, also opened from the panel header: switch, or create, rename or delete. */
export async function pickTheme(themes: ThemeSet, changed: () => void): Promise<void> {
  const current = themes.current();
  type Item = vscode.QuickPickItem & { run: () => unknown };
  const items: Item[] = themes.list().map((theme) => ({
    label: `${theme.id === current.id ? "$(check)" : "$(blank)"} ${theme.name}`,
    description: theme.description,
    run: () => themes.switchTo(theme.id) && changed(),
  }));
  items.push(
    { label: "", kind: vscode.QuickPickItemKind.Separator, run: () => undefined },
    { label: "$(add) New theme…", run: () => newTheme(themes, changed) },
    { label: `$(edit) Rename "${current.name}"…`, run: () => renameTheme(themes, changed) },
  );
  if (current.id !== SCRATCH_ID) items.push({ label: `$(trash) Delete "${current.name}"`, run: () => deleteTheme(themes, changed) });
  const choice = await vscode.window.showQuickPick(items, { placeHolder: `Current theme: ${current.name}` });
  await choice?.run();
}

/** Punaise: New Theme… asks for a name and an optional description, then makes the theme current. */
export async function newTheme(themes: ThemeSet, changed: () => void, ask: Ask = askInput): Promise<void> {
  const name = await ask({ prompt: "Name of the new theme", validateInput: required });
  if (name === undefined) return;
  const description = await ask({ prompt: "Optional description, such as the question you are investigating" });
  themes.create(name, description);
  changed();
}

/** Punaise: Rename Theme… changes the current theme's name and description. */
export async function renameTheme(themes: ThemeSet, changed: () => void, ask: Ask = askInput): Promise<void> {
  const current = themes.current();
  const name = await ask({ prompt: "New name of the theme", value: current.name, validateInput: required });
  if (name === undefined) return;
  const description = await ask({ prompt: "Optional description", value: current.description ?? "" });
  themes.rename(current.id, name, description ?? current.description);
  changed();
}

/** Punaise: Delete Theme deletes the current theme without asking, and offers Undo. */
export async function deleteTheme(themes: ThemeSet, changed: () => void, ask: Notify = notify): Promise<void> {
  const current = themes.current();
  const deleted = themes.delete(current.id);
  if (!deleted) return void vscode.window.showInformationMessage("Punaise: Scratch cannot be deleted.");
  changed();
  if ((await ask(`Punaise: deleted theme "${current.name}".`, "Undo")) !== "Undo") return;
  themes.undoDelete(deleted);
  changed();
}
