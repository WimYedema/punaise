import * as vscode from "vscode";
import { PinStore, ThemeSet } from "@punaise/core";
import { PinboardViewProvider } from "./pinboardView";
import { pinCurrentSymbol, pinSelection, showOutcome, type PinOutcome } from "./pinCommand";
import { CandidateStrip } from "./candidateStrip";
import { PinnedFileWatcher } from "./pinnedFileWatcher";
import { restoreThemes, saveThemesOnChange } from "./pinPersistence";
import { copyPinsAsJson, exportPinsToFile, importPins } from "./pinTransfer";
import { deleteTheme, newTheme, pickTheme, renameTheme } from "./themeCommands";

/** Secondary side bar view containers arrived in VS Code 1.106. */
export function supportsSecondarySidebar(version: string): boolean {
  const [major = 0, minor = 0] = version.split(".").map(Number);
  return major > 1 || (major === 1 && minor >= 106);
}

interface Manifest {
  contributes?: { keybindings?: { command: string; key?: string; mac?: string }[] };
}

/** The pin command's default keybinding, e.g. "Alt+P". VS Code does not tell extensions about rebindings. */
export function defaultKeybinding(manifest: Manifest, platform: string): string | undefined {
  const binding = manifest.contributes?.keybindings?.find((k) => k.command === "punaise.pinCurrentSymbol");
  const key = platform === "darwin" ? (binding?.mac ?? binding?.key) : binding?.key;
  return key?.split("+").map((part) => part.charAt(0).toUpperCase() + part.slice(1)).join("+");
}

/**
 * Punaise: Clear All Pins. Removes every pin and offers Undo, which puts them back in order and
 * keeps anything pinned since after them. `ask` shows the notification and `changed` refreshes the view.
 */
export async function clearAllPins(
  store: PinStore,
  changed: () => void,
  ask: (message: string, action: string) => Thenable<string | undefined> = (message, action) => vscode.window.showInformationMessage(message, action),
): Promise<void> {
  const removed = store.clear();
  if (removed.length === 0) return;
  changed();
  if ((await ask(`Punaise: cleared ${removed.length} pin${removed.length === 1 ? "" : "s"}.`, "Undo")) !== "Undo") return;
  const since = store.list();
  store.restore(removed);
  for (const pin of since) store.add(pin);
  changed();
}

export function activate(context: vscode.ExtensionContext): void {
  const secondary = supportsSecondarySidebar(vscode.version);
  if (!secondary) {
    void vscode.commands.executeCommand("setContext", "punaise.noSecondarySidebar", true);
  }
  const store = new PinStore();
  const themes = new ThemeSet(store);
  const problem = restoreThemes(themes, context.workspaceState);
  if (problem) void vscode.window.showWarningMessage(`Punaise: the saved pins could not be restored. ${problem}`);
  const provider = new PinboardViewProvider(themes, {
    onClearAll: () => void vscode.commands.executeCommand("punaise.clearPins"),
    onPickTheme: () => void vscode.commands.executeCommand("punaise.switchTheme"),
    onPinCandidate: (index) => {
      const result = strip.pin(index);
      if (result) void afterPin({ kind: result.added ? "pinned" : "alreadyPinned", result });
    },
    onRemoved: () => provider.setStrip(strip.html()),
    keybinding: defaultKeybinding(context.extension.packageJSON, process.platform),
    state: context.globalState,
  });
  const strip = new CandidateStrip(store, (html) => provider.setStrip(html));
  const afterPin = async (outcome: PinOutcome) => {
    showOutcome(outcome);
    if (outcome.kind !== "pinned" && outcome.kind !== "alreadyPinned") return;
    provider.setStrip(strip.html());
    await provider.refresh();
    await provider.reveal(secondary ? "punaise.pinboard" : "punaise.pinboardFallback");
  };
  const changed = () => {
    provider.setStrip(strip.html());
    void provider.refresh();
  };
  for (const viewId of ["punaise.pinboard", "punaise.pinboardFallback"]) {
    context.subscriptions.push(vscode.window.registerWebviewViewProvider(viewId, provider));
  }
  context.subscriptions.push(
    strip,
    saveThemesOnChange(themes, context.workspaceState),
    vscode.commands.registerCommand("punaise.clearPins", () => {
      const cleared = themes.current().id;
      // Undo only puts pins back into the theme they were cleared from.
      const ask = async (message: string, action: string) =>
        (await vscode.window.showInformationMessage(message, action)) === action && themes.current().id === cleared ? action : undefined;
      return clearAllPins(store, changed, ask);
    }),
    vscode.commands.registerCommand("punaise.switchTheme", () => pickTheme(themes, changed)),
    vscode.commands.registerCommand("punaise.newTheme", () => newTheme(themes, changed)),
    vscode.commands.registerCommand("punaise.renameTheme", () => renameTheme(themes, changed)),
    vscode.commands.registerCommand("punaise.deleteTheme", () => deleteTheme(themes, changed)),
    vscode.commands.registerCommand("punaise.copyPinsAsJson", () => copyPinsAsJson(themes)),
    vscode.commands.registerCommand("punaise.exportPins", () => exportPinsToFile(themes)),
    vscode.commands.registerCommand("punaise.importPins", async () => {
      const result = await importPins(themes);
      if (result) {
        provider.setStrip(strip.html());
        await provider.refresh();
      }
      return result;
    }),
    vscode.commands.registerCommand("punaise.pinCurrentSymbol", async () => {
      const outcome = await pinCurrentSymbol(store);
      await afterPin(outcome);
      return outcome;
    }),
    vscode.commands.registerCommand("punaise.pinSelection", async () => {
      const outcome = await pinSelection(store);
      await afterPin(outcome);
      return outcome;
    }),
    new PinnedFileWatcher(
      (path) => store.list().some((pin) => pin.path === path),
      (path) => void provider.fileChanged(path),
    ),
    vscode.window.onDidChangeActiveColorTheme(() => provider.themeChanged()),
    vscode.workspace.onDidChangeConfiguration((event) => {
      if (event.affectsConfiguration("editor.tokenColorCustomizations")) provider.themeChanged();
    }),
  );
}

export function deactivate(): void {}
