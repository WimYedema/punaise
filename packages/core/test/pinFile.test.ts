import { describe, test } from "node:test";
import assert from "node:assert/strict";
import { PinStore, parsePinFile, parsePins, serializePins, toPinFile, type Pin, type SymbolPin } from "../src/index.js";

function samplePins(): readonly Pin[] {
  const store = new PinStore();
  store.add({ path: "src/services/simulation.ts", symbol: { name: "run", kind: "method", container: ["SimulationService"], fingerprint: "9c1e4b2a" } });
  store.add({ path: "src/api/simulation.py", symbol: { name: "simulate", kind: "function", container: [] } });
  return store.list();
}

describe("pin file format", () => {
  test("serializes to the theme shape and parses back to the same pins", () => {
    const pins = samplePins();
    const text = serializePins(pins);
    assert.deepEqual(JSON.parse(text).version, 1);
    const parsed = parsePins(text);
    assert.ok(parsed.ok);
    assert.deepEqual(parsed.pins, pins);
    assert.equal(parsed.skipped, 0);
  });

  test("stores identity only, never code or other derived data", () => {
    const pin = samplePins()[0] as SymbolPin | undefined;
    assert.ok(pin);
    const withExtras = { ...pin, code: "run() { secret(); }", symbol: { ...pin.symbol, signature: "run(): number" } } as SymbolPin;
    const stored = JSON.stringify(toPinFile([withExtras]));
    assert.doesNotMatch(stored, /secret|signature|code/);
  });

  test("ignores unknown fields when parsing", () => {
    const result = parsePinFile({
      version: 1,
      name: "Simulation execution",
      pins: [{ id: "a", type: "symbol", path: "a.ts", preferredView: "code", symbol: { name: "a", kind: "function", container: [], extra: 1 } }],
    });
    assert.ok(result.ok);
    assert.deepEqual(result.pins, [{ id: "a", type: "symbol", path: "a.ts", symbol: { name: "a", kind: "function", container: [] } }]);
  });

  test("skips pin types this version does not support, and counts them", () => {
    const result = parsePinFile({
      version: 1,
      pins: [
        { id: "doc", type: "markdown", path: "docs/a.md", heading: { text: "A", level: 2 } },
        { id: "a", type: "symbol", path: "a.ts", symbol: { name: "a", kind: "function", container: [] } },
      ],
    });
    assert.ok(result.ok);
    assert.equal(result.pins.length, 1);
    assert.equal(result.skipped, 1);
  });

  test("rejects invalid input with a specific message", () => {
    const error = (value: unknown) => {
      const result = typeof value === "string" ? parsePins(value) : parsePinFile(value);
      assert.equal(result.ok, false);
      return result.ok ? "" : result.error;
    };
    assert.match(error("{ not json"), /not valid JSON/);
    assert.match(error([1, 2]), /JSON object with `version` and `pins`/);
    assert.match(error({ version: 2, pins: [] }), /Unsupported version 2/);
    assert.match(error({ pins: [] }), /Unsupported version undefined/);
    assert.match(error({ version: 1, pins: {} }), /`pins` to be an array/);
    assert.match(error({ version: 1, pins: [{ type: "symbol", path: "a.ts", symbol: {} }] }), /^Pin 1: `id`/);
    const pin = (symbol: object) => ({ version: 1, pins: [{ id: "a", type: "symbol", path: "a.ts", symbol }] });
    assert.match(error(pin({ kind: "function", container: [] })), /`symbol.name`/);
    assert.match(error(pin({ name: "a", kind: "lambda", container: [] })), /"lambda" is not a known symbol kind/);
    assert.match(error(pin({ name: "a", kind: "function", container: "X" })), /`symbol.container`/);
    assert.match(error(pin({ name: "a", kind: "function", container: [], fingerprint: 7 })), /`symbol.fingerprint`/);
  });
});

describe("PinStore persistence hooks", () => {
  test("notifies after add and remove, not for duplicates or unknown ids", () => {
    const store = new PinStore();
    let changes = 0;
    const unsubscribe = store.onChange(() => changes++);
    const { pin } = store.add({ path: "a.ts", symbol: { name: "a", kind: "function", container: [] } });
    store.add({ path: "a.ts", symbol: { name: "a", kind: "function", container: [] } });
    store.remove("missing");
    store.remove(pin.id);
    assert.equal(changes, 2);
    unsubscribe();
    store.add({ path: "b.ts", symbol: { name: "b", kind: "function", container: [] } });
    assert.equal(changes, 2);
  });

  test("clear removes every pin, returns them in order and notifies once", () => {
    const store = new PinStore();
    store.restore(samplePins());
    let changes = 0;
    store.onChange(() => changes++);
    assert.deepEqual(store.clear().map((pin) => pin.id), ["simulation-service-run", "simulate"]);
    assert.deepEqual(store.list(), []);
    assert.deepEqual(store.clear(), [], "clearing an empty set");
    assert.equal(changes, 1);
  });

  test("restore brings back pins with their ids and order", () => {
    const pins = samplePins();
    const store = new PinStore();
    store.restore([...pins].reverse());
    assert.deepEqual(store.list().map((pin) => pin.id), ["simulate", "simulation-service-run"]);
    assert.equal(store.add({ path: "src/api/simulation.py", symbol: { name: "simulate", kind: "function", container: [] } }).added, false);
  });
});
