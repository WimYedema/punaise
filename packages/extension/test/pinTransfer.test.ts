import * as assert from "node:assert/strict";
import * as vscode from "vscode";
import { PinStore, SCRATCH_ID, ThemeSet } from "@punaise/core";
import { PINS_KEY, THEMES_KEY, restorePins, restoreThemes, saveThemesOnChange } from "../src/pinPersistence";
import { copyPinsAsJson, importPinsText } from "../src/pinTransfer";

/** An in-memory stand-in for `workspaceState`. */
class MemoryState implements vscode.Memento {
  private readonly values = new Map<string, unknown>();
  keys(): readonly string[] {
    return [...this.values.keys()];
  }
  get<T>(key: string, defaultValue?: T): T | undefined {
    return (this.values.has(key) ? this.values.get(key) : defaultValue) as T | undefined;
  }
  async update(key: string, value: unknown): Promise<void> {
    this.values.set(key, value);
  }
}

function twoPins(): PinStore {
  return twoPinThemes().pins;
}

function twoPinThemes(): ThemeSet {
  const themes = new ThemeSet(new PinStore());
  themes.pins.add({ path: "sample.ts", symbol: { name: "run", kind: "method", container: ["SimulationService"] } });
  themes.pins.add({ path: "sample.py", symbol: { name: "decorated", kind: "function", container: [] } });
  return themes;
}

suite("Persistence and transfer", () => {
  test("themes, their pins and open cards come back from workspace state", () => {
    const state = new MemoryState();
    const before = new ThemeSet(new PinStore());
    const saving = saveThemesOnChange(before, state);
    before.pins.add({ path: "sample.py", symbol: { name: "decorated", kind: "function", container: [] } });
    before.create("Simulation", "From request to result");
    before.pins.add({ path: "sample.ts", symbol: { name: "run", kind: "method", container: ["SimulationService"] } });
    before.setExpanded("simulation-service-run", true);
    saving.dispose();

    const after = new ThemeSet(new PinStore());
    assert.equal(restoreThemes(after, state), undefined);
    assert.deepEqual(after.list(), before.list());
    assert.deepEqual(after.pins.list(), before.pins.list());
    assert.deepEqual([...after.expanded()], ["simulation-service-run"]);
    after.switchTo(SCRATCH_ID);
    assert.deepEqual(after.pins.list().map((pin) => pin.id), ["decorated"]);
  });

  test("pins saved by 0.2.0 appear in Scratch", () => {
    const state = new MemoryState();
    void state.update(PINS_KEY, { version: 1, pins: [{ id: "decorated", type: "symbol", path: "sample.py", symbol: { name: "decorated", kind: "function", container: [] } }] });
    const themes = new ThemeSet(new PinStore());
    saveThemesOnChange(themes, state);
    assert.equal(restoreThemes(themes, state), undefined);
    assert.equal(themes.current().id, SCRATCH_ID);
    assert.deepEqual(themes.pins.list().map((pin) => pin.id), ["decorated"]);
    assert.ok(state.get(THEMES_KEY), "the themes are saved from then on");
  });

  test("notes survive a restart and Copy as JSON then Import", async () => {
    const state = new MemoryState();
    const before = twoPinThemes();
    saveThemesOnChange(before, state);
    before.pins.setNote("simulation-service-run", "Retries are handled in the worker.");
    const after = new ThemeSet(new PinStore());
    restoreThemes(after, state);
    assert.equal(after.pins.list()[0]?.note, "Retries are handled in the worker.");

    await copyPinsAsJson(after);
    const imported = new PinStore();
    importPinsText(imported, await vscode.env.clipboard.readText());
    assert.deepEqual(imported.list(), before.pins.list());
  });

  test("what is stored is identity only, never code", async () => {
    const state = new MemoryState();
    const themes = new ThemeSet(new PinStore());
    saveThemesOnChange(themes, state);
    themes.pins.add({ path: "sample.ts", symbol: { name: "run", kind: "method", container: ["SimulationService"] } });
    const stored = JSON.stringify(state.get(THEMES_KEY));
    assert.equal(stored, '{"version":1,"current":"scratch","themes":[{"id":"scratch","name":"Scratch","pins":[{"id":"simulation-service-run","type":"symbol","path":"sample.ts","symbol":{"name":"run","kind":"method","container":["SimulationService"]}}],"expanded":[]}]}');
  });

  test("unreadable saved pins are reported and leave the store empty", () => {
    const state = new MemoryState();
    void state.update(PINS_KEY, { version: 7, pins: [] });
    const store = new PinStore();
    assert.match(restorePins(store, state) ?? "", /Unsupported version 7/);
    assert.equal(store.list().length, 0);
  });

  test("Copy as JSON, then import elsewhere, reproduces the pins; importing twice adds no duplicates", async () => {
    const source = twoPinThemes();
    source.rename(SCRATCH_ID, "Scratch", "Two pins");
    await copyPinsAsJson(source);
    const text = await vscode.env.clipboard.readText();
    assert.match(text, /"name": "Scratch",\s+"description": "Two pins"/);

    const target = new PinStore();
    assert.deepEqual(importPinsText(target, text), { added: 2, duplicates: 0, skipped: 0 });
    assert.deepEqual(target.list(), source.pins.list());
    assert.deepEqual(importPinsText(target, text), { added: 0, duplicates: 2, skipped: 0 });
    assert.equal(target.list().length, 2);
  });

  test("invalid input gives a specific message and changes nothing", () => {
    const store = twoPins();
    assert.match(String(importPinsText(store, "{ not json")), /not valid JSON/);
    assert.match(String(importPinsText(store, '{"version":2,"pins":[]}')), /Unsupported version 2/);
    assert.match(String(importPinsText(store, '{"version":1,"pins":[{"id":"x","type":"symbol","path":"a.ts","symbol":{"name":"x","kind":"function","container":[]}},{"id":"y"}]}')), /Pin 2/);
    assert.equal(store.list().length, 2, "a partly valid file adds nothing");
  });
});
