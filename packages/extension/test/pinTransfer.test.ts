import * as assert from "node:assert/strict";
import * as vscode from "vscode";
import { PinStore } from "@punaise/core";
import { PINS_KEY, restorePins, savePinsOnChange } from "../src/pinPersistence";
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
  const store = new PinStore();
  store.add({ path: "sample.ts", symbol: { name: "run", kind: "method", container: ["SimulationService"] } });
  store.add({ path: "sample.py", symbol: { name: "decorated", kind: "function", container: [] } });
  return store;
}

suite("Persistence and transfer", () => {
  test("pins and their order come back from workspace state", () => {
    const state = new MemoryState();
    const before = new PinStore();
    const saving = savePinsOnChange(before, state);
    before.add({ path: "sample.py", symbol: { name: "decorated", kind: "function", container: [] } });
    before.add({ path: "sample.ts", symbol: { name: "run", kind: "method", container: ["SimulationService"] } });
    saving.dispose();

    const after = new PinStore();
    assert.equal(restorePins(after, state), undefined);
    assert.deepEqual(after.list(), before.list());
  });

  test("notes survive a restart and Copy as JSON then Import", async () => {
    const state = new MemoryState();
    const before = twoPins();
    savePinsOnChange(before, state);
    before.setNote("simulation-service-run", "Retries are handled in the worker.");
    const after = new PinStore();
    restorePins(after, state);
    assert.equal(after.list()[0]?.note, "Retries are handled in the worker.");

    await copyPinsAsJson(after);
    const imported = new PinStore();
    importPinsText(imported, await vscode.env.clipboard.readText());
    assert.deepEqual(imported.list(), before.list());
  });

  test("what is stored is identity only, never code", async () => {
    const state = new MemoryState();
    const store = new PinStore();
    savePinsOnChange(store, state);
    store.add({ path: "sample.ts", symbol: { name: "run", kind: "method", container: ["SimulationService"] } });
    const stored = JSON.stringify(state.get(PINS_KEY));
    assert.equal(stored, '{"version":1,"pins":[{"id":"simulation-service-run","type":"symbol","path":"sample.ts","symbol":{"name":"run","kind":"method","container":["SimulationService"]}}]}');
  });

  test("unreadable saved pins are reported and leave the store empty", () => {
    const state = new MemoryState();
    void state.update(PINS_KEY, { version: 7, pins: [] });
    const store = new PinStore();
    assert.match(restorePins(store, state) ?? "", /Unsupported version 7/);
    assert.equal(store.list().length, 0);
  });

  test("Copy as JSON, then import elsewhere, reproduces the pins; importing twice adds no duplicates", async () => {
    const source = twoPins();
    await copyPinsAsJson(source);
    const text = await vscode.env.clipboard.readText();

    const target = new PinStore();
    assert.deepEqual(importPinsText(target, text), { added: 2, duplicates: 0, skipped: 0 });
    assert.deepEqual(target.list(), source.list());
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
