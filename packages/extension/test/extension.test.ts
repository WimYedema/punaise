import * as assert from "node:assert/strict";
import * as vscode from "vscode";
import { PinStore } from "@punaise/core";
import { clearAllPins, defaultKeybinding, supportsSecondarySidebar } from "../src/extension";
import { renderPinboardHtml } from "../src/pinboardView";

suite("Punaise extension", () => {
  test("activates", async () => {
    const extension = vscode.extensions.getExtension("ienfald.punaise");
    assert.ok(extension, "extension is installed");
    await extension.activate();
    assert.equal(extension.isActive, true);
  });

  test("the pinboard view can be revealed", async () => {
    await vscode.commands.executeCommand("punaise.pinboard.focus");
  });

  test("detects secondary side bar support by version", () => {
    assert.equal(supportsSecondarySidebar("1.105.2"), false);
    assert.equal(supportsSecondarySidebar("1.106.0"), true);
    assert.equal(supportsSecondarySidebar("2.0.0"), true);
  });

  test("the empty state shows the default keybinding for the platform", () => {
    const manifest = vscode.extensions.getExtension("ienfald.punaise")?.packageJSON;
    assert.equal(defaultKeybinding(manifest, "win32"), "Alt+P");
    assert.equal(defaultKeybinding(manifest, "darwin"), "Cmd+Alt+P");
    const empty = renderPinboardHtml("n", undefined, "", "Alt+P");
    assert.match(empty, /press <kbd>Alt\+P<\/kbd>/);
    assert.match(empty, /data-dismiss="hint">Don't show again/);
  });

  test("a dismissed hint, or any pins, hide the call to action", () => {
    assert.doesNotMatch(renderPinboardHtml("n", undefined, "", undefined), /<kbd>/);
    assert.match(renderPinboardHtml("n", undefined, "", undefined), /No pins yet/);
    assert.doesNotMatch(renderPinboardHtml("n", { html: "<details></details>", css: "" }, "", "Alt+P"), /<kbd>|No pins yet/);
  });

  test("Clear all removes every pin; Undo brings them back in order and keeps pins added since", async () => {
    const store = new PinStore();
    store.add({ path: "sample.ts", symbol: { name: "run", kind: "method", container: ["SimulationService"] } });
    store.add({ path: "sample.ts", symbol: { name: "parse", kind: "function", container: [] } });
    const before = store.list();
    let refreshes = 0;
    let undo: (choice: string | undefined) => void = () => undefined;
    const done = clearAllPins(store, () => refreshes++, () => new Promise((resolve) => (undo = resolve)));
    assert.deepEqual(store.list(), []);
    store.add({ path: "sample.ts", symbol: { name: "parse", kind: "function", container: [] } });
    store.add({ path: "sample.ts", symbol: { name: "format", kind: "function", container: ["Utils"] } });
    undo("Undo");
    await done;
    assert.deepEqual(store.list().map((pin) => pin.id), [...before.map((pin) => pin.id), "utils-format"]);
    assert.equal(refreshes, 2);
  });

  test("Clear all stays cleared when the notification is dismissed, and does nothing when empty", async () => {
    const store = new PinStore();
    store.add({ path: "sample.ts", symbol: { name: "run", kind: "method", container: ["SimulationService"] } });
    await clearAllPins(store, () => undefined, async () => undefined);
    assert.deepEqual(store.list(), []);
    let asked = false;
    await clearAllPins(store, () => undefined, async () => ((asked = true), undefined));
    assert.equal(asked, false, "no notification for an empty set");
  });

  test("the Clear all link appears only when there are pins", () => {
    assert.doesNotMatch(renderPinboardHtml("n", undefined, "", "Alt+P"), /data-action="clearAll"/);
    assert.match(renderPinboardHtml("n", { html: "<details></details>", css: "" }), /<button class="link" data-action="clearAll">Clear all<\/button>/);
  });

  test("webview HTML has a strict CSP and only nonce-tagged inline script", () => {
    const html = renderPinboardHtml("abc");
    assert.match(html, /default-src 'none'; style-src 'nonce-abc'; script-src 'nonce-abc';/);
    assert.deepEqual(html.match(/<script[^>]*>/gi), ['<script nonce="abc">']);
    assert.doesNotMatch(html, /https?:|src=/i);
    assert.match(html, /Punaise/);
  });
});
