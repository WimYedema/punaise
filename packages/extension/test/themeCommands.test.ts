import * as assert from "node:assert/strict";
import { PinStore, SCRATCH_ID, ThemeSet, serializePins } from "@punaise/core";
import { deleteTheme, newTheme, renameTheme } from "../src/themeCommands";
import { importIntoTheme } from "../src/pinTransfer";
import { renderPinboardHtml } from "../src/pinboardView";

const run = { path: "sample.ts", symbol: { name: "run", kind: "method" as const, container: ["SimulationService"] } };

/** Answers input boxes in order. */
function answers(...values: (string | undefined)[]) {
  return async () => values.shift();
}

suite("Themes", () => {
  test("New Theme creates and switches; Rename changes name and description", async () => {
    const themes = new ThemeSet(new PinStore());
    let changes = 0;
    await newTheme(themes, () => changes++, answers("Auth flow", "Where is the session made?"));
    assert.deepEqual(themes.current(), { id: "auth-flow", name: "Auth flow", description: "Where is the session made?" });
    await renameTheme(themes, () => changes++, answers("Login", ""));
    assert.deepEqual(themes.current(), { id: "auth-flow", name: "Login" });
    await newTheme(themes, () => changes++, answers(undefined));
    assert.equal(themes.list().length, 2, "cancelling creates nothing");
    assert.equal(changes, 2);
  });

  test("Delete Theme switches to Scratch and Undo brings the theme and its pins back", async () => {
    const themes = new ThemeSet(new PinStore());
    themes.create("Auth");
    themes.pins.add(run);
    let undo: (choice: string | undefined) => void = () => undefined;
    const done = deleteTheme(themes, () => undefined, () => new Promise((resolve) => (undo = resolve)));
    assert.equal(themes.current().id, SCRATCH_ID);
    assert.deepEqual(themes.list().map((t) => t.id), [SCRATCH_ID]);
    undo("Undo");
    await done;
    assert.equal(themes.current().id, "auth");
    assert.deepEqual(themes.pins.list().map((pin) => pin.id), ["simulation-service-run"]);
  });

  test("Scratch is never deleted", async () => {
    const themes = new ThemeSet(new PinStore());
    let asked = false;
    await deleteTheme(themes, () => undefined, async () => ((asked = true), undefined));
    assert.equal(asked, false);
    assert.deepEqual(themes.list().map((t) => t.id), [SCRATCH_ID]);
  });

  test("an exported theme imports as a new theme with the same name, or into the current theme", () => {
    const source = new PinStore();
    source.add(run);
    const text = serializePins(source.list(), { name: "Simulation", description: "From request to result" });
    const themes = new ThemeSet(new PinStore());
    assert.deepEqual(importIntoTheme(themes, text, true), { added: 1, duplicates: 0, skipped: 0 });
    assert.deepEqual(themes.current(), { id: "simulation", name: "Simulation", description: "From request to result" });
    themes.switchTo(SCRATCH_ID);
    assert.deepEqual(importIntoTheme(themes, text, false), { added: 1, duplicates: 0, skipped: 0 });
    assert.equal(themes.current().id, SCRATCH_ID);
    assert.equal(themes.list().length, 2);
    assert.match(String(importIntoTheme(themes, "nope", true)), /not valid JSON/);
    assert.equal(themes.list().length, 2, "invalid input creates no theme");
  });

  test("the header shows the current theme's name as a picker button, and its description", () => {
    const html = renderPinboardHtml("n", undefined, "", undefined, { id: "auth", name: "Auth <flow>", description: "Why?" });
    assert.match(html, /<button class="link" data-action="pickTheme"[^>]*>Auth &lt;flow&gt; ▾<\/button>/);
    assert.match(html, /<p class="description">Why\?<\/p>/);
  });
});
