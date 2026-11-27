import { describe, test } from "node:test";
import assert from "node:assert/strict";
import { PinStore, parsePinFile, parsePins, serializePins } from "../src/index.js";
import { NOTE_MAX_LENGTH, normalizeNote } from "../src/pin.js";

function onePin(): PinStore {
  const store = new PinStore();
  store.add({ path: "a.ts", symbol: { name: "run", kind: "method", container: ["Service"] } });
  return store;
}

describe("pin notes", () => {
  test("are stored as one trimmed line of at most 200 characters", () => {
    assert.equal(normalizeNote("  Retries are\r\nnot handled\there.  "), "Retries are not handled here.");
    assert.equal(normalizeNote("x".repeat(250))?.length, NOTE_MAX_LENGTH);
    assert.equal(normalizeNote(`${"a".repeat(199)} b`), "a".repeat(199), "no trailing space after cutting");
    assert.equal(normalizeNote(" \n "), undefined);
  });

  test("can be set, edited and removed, notifying only on change", () => {
    const store = onePin();
    let changes = 0;
    store.onChange(() => changes++);
    const id = store.list()[0]?.id ?? "";
    assert.equal(store.setNote(id, " first\nthought "), true);
    assert.equal(store.list()[0]?.note, "first thought");
    store.setNote(id, "first thought");
    store.setNote(id, "second");
    assert.equal(store.list()[0]?.note, "second");
    store.setNote(id, "   ");
    assert.equal("note" in (store.list()[0] ?? {}), false, "an empty note removes it");
    assert.equal(store.setNote("missing", "x"), false);
    assert.equal(changes, 3);
  });

  test("round-trip through the pin file, and pins without one have no note field", () => {
    const store = onePin();
    store.add({ path: "b.ts", symbol: { name: "b", kind: "function", container: [] } });
    store.setNote("service-run", "Retries are handled in the worker.");
    const text = serializePins(store.list());
    assert.match(text, /"note": "Retries are handled in the worker."/);
    const parsed = parsePins(text);
    assert.ok(parsed.ok);
    assert.deepEqual(parsed.pins, store.list());
    assert.equal("note" in (parsed.pins[1] ?? {}), false);
  });

  test("are normalized on import and must be strings", () => {
    const file = (note: unknown) => ({ version: 1, pins: [{ id: "a", type: "symbol", path: "a.ts", note, symbol: { name: "a", kind: "function", container: [] } }] });
    const parsed = parsePinFile(file(`line one\nline two ${"x".repeat(300)}`));
    assert.ok(parsed.ok);
    assert.equal(parsed.pins[0]?.note?.length, NOTE_MAX_LENGTH);
    assert.match(parsed.pins[0]?.note ?? "", /^line one line two x+$/);
    const empty = parsePinFile(file("  "));
    assert.ok(empty.ok);
    assert.equal("note" in (empty.pins[0] ?? {}), false);
    const wrong = parsePinFile(file(7));
    assert.equal(wrong.ok, false);
    assert.match(wrong.ok ? "" : wrong.error, /`note` must be a string/);
  });
});
