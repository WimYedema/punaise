import * as assert from "node:assert/strict";
import * as vscode from "vscode";
import { PinStore, serializePins, type SelectionPin } from "@punaise/core";
import { pinCurrentSymbol, pinSelection } from "../src/pinCommand";
import { renderCards, repinTarget, type RenderContext } from "../src/pinRenderer";
import { CodeHighlighter, StyleClasses } from "../src/highlighter";

const SOURCE = `export class Service {
  run(id: string): number {
    const length = id.length;
    console.log("pinned line", length);
    return length;
  }
}

export const first = 1;
export const second = 2;
`;

const uri = () => {
  const root = vscode.workspace.workspaceFolders?.[0];
  assert.ok(root);
  return vscode.Uri.joinPath(root.uri, "selection.ts");
};

/** Selects whole lines from the one containing `from` through the one containing `to`, as a mouse drag over line numbers would. */
async function selectLines(from: string, to = from): Promise<void> {
  const editor = await vscode.window.showTextDocument(await vscode.workspace.openTextDocument(uri()));
  const text = editor.document.getText();
  const start = editor.document.positionAt(text.indexOf(from)).line;
  const end = editor.document.positionAt(text.indexOf(to)).line;
  assert.ok(text.includes(from) && text.includes(to));
  editor.selection = new vscode.Selection(start, 0, end + 1, 0);
}

/** Replaces the first occurrence of `from` without saving. */
async function replace(from: string, to: string): Promise<void> {
  const document = await vscode.workspace.openTextDocument(uri());
  const offset = document.getText().indexOf(from);
  assert.notEqual(offset, -1);
  const edit = new vscode.WorkspaceEdit();
  edit.replace(uri(), new vscode.Range(document.positionAt(offset), document.positionAt(offset + from.length)), to);
  assert.ok(await vscode.workspace.applyEdit(edit));
}

const text = (html: string) => html.replace(/<[^>]+>/g, "").replace(/&quot;/g, '"');

suite("Selection pins", () => {
  let store: PinStore;
  let context: RenderContext;
  const card = async () => (await renderCards(store.list(), context))[0]?.html ?? "";

  setup(async () => {
    await vscode.workspace.fs.writeFile(uri(), new TextEncoder().encode(SOURCE));
    store = new PinStore();
    context = { highlighter: new CodeHighlighter(), classes: new StyleClasses(), expanded: new Set(), shown: new Map(), onMoved: (id, target) => store.reanchor(id, target) };
  });

  teardown(async () => {
    await vscode.window.showTextDocument(await vscode.workspace.openTextDocument(uri()));
    await vscode.commands.executeCommand("workbench.action.files.revert");
    await vscode.commands.executeCommand("workbench.action.closeAllEditors");
    await vscode.workspace.fs.delete(uri());
  });

  test("pins lines in a method, anchored to the method, once", async () => {
    await selectLines("console.log", "return length");
    const outcome = await pinSelection(store, 5000);
    assert.equal(outcome.kind, "pinned");
    const pin = store.list()[0] as SelectionPin;
    assert.deepEqual(pin.anchor, { container: ["Service", "run"], startLine: 2, endLine: 3 });
    assert.equal((await pinSelection(store, 5000)).kind, "alreadyPinned");
    assert.equal(store.list().length, 1);
  });

  test("anchors top-level lines to the file", async () => {
    await selectLines("export const first", "export const second");
    await pinSelection(store, 5000);
    assert.deepEqual((store.list()[0] as SelectionPin).anchor.container, []);
  });

  test("Pin Current Symbol pins whole selected lines, but the symbol for a word or a cursor", async () => {
    await selectLines("console.log");
    assert.equal((await pinCurrentSymbol(store, 5000)).kind, "pinned");
    assert.equal(store.list()[0]?.type, "selection");

    const editor = vscode.window.activeTextEditor;
    assert.ok(editor);
    editor.selection = new vscode.Selection(3, 4, 3, 41); // the whole line without its indent
    assert.equal((await pinCurrentSymbol(store, 5000)).kind, "alreadyPinned");

    editor.selection = new vscode.Selection(3, 4, 3, 11); // "console"
    await pinCurrentSymbol(store, 5000);
    editor.selection = new vscode.Selection(4, 6, 4, 6);
    await pinCurrentSymbol(store, 5000);
    assert.deepEqual(store.list().map((pin) => pin.type), ["selection", "symbol"]);
  });

  test("an empty selection pins nothing", async () => {
    await selectLines("console.log");
    const editor = vscode.window.activeTextEditor;
    assert.ok(editor);
    editor.selection = new vscode.Selection(3, 2, 3, 2);
    assert.equal((await pinSelection(store, 5000)).kind, "noSelection");
  });

  test("the card follows the lines through edits above them and reformatting, and shows as changed once they change", async () => {
    await selectLines("console.log");
    await pinSelection(store, 5000);
    assert.match(text(await card()), /lines 4–4.*console\.log\("pinned line", length\);/s);

    await replace("export class Service {", "// moved down\n\nexport class Service {");
    assert.match(text(await card()), /lines 6–6.*console\.log/s);
    await replace("    const length", "    const extra = 0;\n    const length");
    assert.match(text(await card()), /lines 7–7.*console\.log/s);
    assert.equal((store.list()[0] as SelectionPin).anchor.startLine, 3, "the stored offset followed the lines");

    await replace(`console.log("pinned line", length);`, `console.log( "pinned line",length );`);
    assert.match(await card(), /class="pin selection"/);

    await replace(`"pinned line"`, `"changed line"`);
    assert.match(await card(), /class="pin selection changed" data-id="service-run-selection"/);
  });

  test("a move inside the symbol shows a glyph naming it until confirmed; a move of the whole symbol does not", async () => {
    await selectLines("console.log");
    await pinSelection(store, 5000);
    await card();
    await replace("export class Service {", "// moved down\nexport class Service {");
    assert.doesNotMatch(await card(), /data-confirm/);
    await replace("    const length", "    const extra = 0;\n    const length");
    assert.match(await card(), /data-confirm="service-run-selection" title="Moved 1 line down in Service › run\. Click to dismiss\."/);
    const pin = store.list()[0] as SelectionPin;
    assert.ok(store.confirm(pin.id));
    assert.doesNotMatch(await card(), /data-confirm/);
    assert.equal(JSON.parse(serializePins(store.list())).pins[0].confirmed, undefined, "confirming is saved");
  });

  test("a changed selection offers Re-pin as shown, which resolves it", async () => {
    await selectLines("console.log");
    await pinSelection(store, 5000);
    await replace(`"pinned line"`, `"changed line"`);
    const html = await card();
    assert.match(text(html), /changed.*These lines changed\..*Re-pin as shown.*Unpin.*console\.log\("changed line", length\);/s);
    assert.match(html, /data-repin="service-run-selection"/);
    const target = await repinTarget(store.list()[0] as SelectionPin);
    assert.ok(target && store.repin("service-run-selection", target));
    const after = await card();
    assert.match(after, /class="pin selection" data-id/);
    assert.doesNotMatch(after, /data-confirm|changed-badge/);
  });

  test("with the symbol gone and two equal copies left, the card lists both and picking one resolves it", async () => {
    await selectLines("console.log");
    await pinSelection(store, 5000);
    const method = (name: string) => `  ${name}(id: string): number {\n    const length = id.length;\n    console.log("pinned line", length);\n    return length;\n  }\n`;
    const document = await vscode.workspace.openTextDocument(uri());
    const edit = new vscode.WorkspaceEdit();
    edit.replace(uri(), new vscode.Range(0, 0, document.lineCount, 0), `export class Service {\n${method("walk")}${method("jump")}}\n`);
    assert.ok(await vscode.workspace.applyEdit(edit));
    const html = await card();
    assert.match(text(html), /These lines appear 2 times in selection\.ts\. Pin one: line 4 line 9/);
    const target = await repinTarget(store.list()[0] as SelectionPin, 8);
    assert.ok(target && store.repin("service-run-selection", target));
    assert.deepEqual((store.list()[0] as SelectionPin).anchor.container, ["Service", "jump"]);
    assert.match(text(await card()), /Service › jump.*lines 9–9/s);
  });

  test("what is stored contains no code", async () => {
    await selectLines("console.log", "return length");
    await pinSelection(store, 5000);
    assert.doesNotMatch(serializePins(store.list()), /console|length|pinned line/);
  });
});
