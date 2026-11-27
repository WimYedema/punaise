import { describe, test } from "node:test";
import assert from "node:assert/strict";
import { PinStore, anchorSelection, findSelection, moveHint, parsePins, serializePins, type SelectionPin, type SymbolNode } from "../src/index.js";

function node(name: string, kind: SymbolNode["kind"], lines: [number, number], children: SymbolNode[] = []): SymbolNode {
  return { name, kind, range: { start: { line: lines[0], character: 0 }, end: { line: lines[1], character: 1 } }, children };
}

/** Symbols for a file holding `class Service { run() { … } }`, wherever those lines are. */
function symbolsOf(lines: string[]): SymbolNode[] {
  const at = (text: string, from = 0) => lines.findIndex((line, i) => i >= from && line === text);
  const service = at("class Service {");
  const run = at("  run() {");
  const children = run === -1 ? [] : [node("run", "method", [run, at("  }", run)], [node("a", "variable", [run + 1, run + 1])])];
  return [node("Service", "class", [service, at("}", service)], children)];
}

const FILE = ["class Service {", "  run() {", "    const a = 1;", "    log(a);", "    return a;", "  }", "}", "const top = 1;", "const other = 2;"];

/** Pins lines `start`–`end` of `lines` and returns a function that finds them in an edited copy. */
function pin(lines: string[], start: number, end: number) {
  const target = anchorSelection(symbolsOf(lines), lines, { start, end });
  return { target, find: (edited: string[]) => findSelection(symbolsOf(edited), edited, target) };
}

describe("selection anchoring", () => {
  test("anchors to the innermost enclosing symbol, skipping locals, with offsets from its first line", () => {
    const { target } = pin(FILE, 2, 3);
    assert.deepEqual(target.anchor, { container: ["Service", "run"], startLine: 1, endLine: 2 });
  });

  test("anchors top-level lines to the file", () => {
    assert.deepEqual(pin(FILE, 7, 8).target.anchor, { container: [], startLine: 7, endLine: 8 });
  });

  test("stores hashes only", () => {
    const { hashes } = pin(FILE, 2, 3).target;
    assert.doesNotMatch(JSON.stringify(hashes), /log|const/);
    for (const hash of Object.values(hashes)) assert.match(hash, /^[0-9a-f]{16}$/);
  });
});

describe("findSelection", () => {
  test("finds the lines at the stored offset", () => {
    assert.deepEqual(pin(FILE, 3, 4).find(FILE), { state: "found", range: { start: 3, end: 4 } });
  });

  test("follows the lines when code above the symbol changes", () => {
    const edited = ["// header", "", ...FILE];
    assert.deepEqual(pin(FILE, 3, 4).find(edited), { state: "found", range: { start: 5, end: 6 } });
  });

  test("follows the lines when code above them inside the symbol changes", () => {
    const edited = [...FILE.slice(0, 2), "    const b = 2;", ...FILE.slice(2)];
    assert.deepEqual(pin(FILE, 3, 4).find(edited), { state: "found", range: { start: 4, end: 5 } });
  });

  test("ignores whitespace-only changes", () => {
    const edited = FILE.map((line) => (line === "    log(a);" ? "\tlog( a );" : line));
    assert.deepEqual(pin(FILE, 3, 4).find(edited), { state: "found", range: { start: 3, end: 4 } });
  });

  test("is changed when the anchor is there but the lines match nowhere, showing what is at the stored offset", () => {
    const edited = FILE.map((line) => (line === "    log(a);" ? "    warn(a);" : line));
    assert.deepEqual(pin(FILE, 3, 4).find(edited), { state: "changed", range: { start: 3, end: 4 } });
  });

  test("is missing when the anchor is gone and the lines match nowhere", () => {
    const edited = FILE.map((line) => line.replace("log(a)", "warn(a)").replace("run()", "walk()"));
    assert.deepEqual(pin(FILE, 3, 4).find(edited), { state: "missing" });
  });

  test("is ambiguous when the anchor is gone and copies tie on context", () => {
    const lines = ["class Service {", "  run() {", "    retry();", "  }", "}"];
    const edited = ["class Service {", "  walk() {", "    retry();", "  }", "}", "class Other {", "  jump() {", "    retry();", "  }", "}"];
    assert.deepEqual(pin(lines, 2, 2).find(edited), { state: "ambiguous", candidates: [{ start: 2, end: 2 }, { start: 7, end: 7 }] });
  });

  test("picks the copy whose context matches", () => {
    const lines = ["class Service {", "  run() {", "    start();", "    retry();", "    middle();", "    retry();", "    end();", "  }", "}"];
    const edited = [...lines.slice(0, 2), "    extra();", ...lines.slice(2)];
    // Both copies are one line from the stored offset, which now holds middle().
    assert.deepEqual(pin(lines, 5, 5).find(edited), { state: "found", range: { start: 6, end: 6 } });
  });

  test("with identical context, picks the copy nearest the stored offset", () => {
    const body = ["    a();", "    a();", "    retry();", "    a();", "    a();", "    retry();", "    a();", "    a();"];
    const lines = ["class Service {", "  run() {", ...body, "  }", "}"];
    const edited = [...lines.slice(0, 2), "    extra();", ...lines.slice(2)];
    assert.deepEqual(pin(lines, 7, 7).find(edited), { state: "found", range: { start: 8, end: 8 } });
  });
});

describe("moveHint", () => {
  const at = (lines: string[], start: number) => anchorSelection(symbolsOf(lines), lines, { start, end: start });
  const body = ["class Service {", "  run() {", "    one();", "    two();", "  }", "}", "three();"];

  test("says nothing when the anchor is the same", () => {
    assert.equal(moveHint(at(body, 3), at(["// x", ...body], 4)), undefined);
  });

  test("names a move inside the symbol", () => {
    const edited = [...body.slice(0, 2), "    zero();", "    zero();", ...body.slice(2)];
    assert.equal(moveHint(at(body, 3), at(edited, 5)), "Moved 2 lines down in Service › run.");
  });

  test("names a move to another place, and warns when the surrounding code differs", () => {
    const edited = ["class Service {", "  run() {", "  }", "}", "two();"];
    assert.equal(moveHint(at(body, 3), at(edited, 4)), "Now in the file; was in Service › run. The code around it is different, so this may be another copy of the lines.");
  });
});

describe("selection pins in the store and file format", () => {
  const target = { path: "src/service.ts", ...anchorSelection(symbolsOf(FILE), FILE, { start: 3, end: 4 }) };

  test("are pinned once, with an id from the anchor", () => {
    const store = new PinStore();
    assert.equal(store.add(target).pin.id, "service-run-selection");
    assert.equal(store.add(structuredClone(target)).added, false);
    assert.equal(store.add({ ...target, path: "src/other.ts", anchor: { ...target.anchor, container: [] } }).pin.id, "other-ts-selection");
  });

  test("reanchor follows the lines and keeps the confirmed place until confirm", () => {
    const store = new PinStore();
    const { pin: added } = store.add(target);
    const moved = anchorSelection(symbolsOf(FILE), FILE, { start: 2, end: 3 });
    assert.ok(store.reanchor(added.id, moved));
    const pin = () => store.list()[0] as SelectionPin;
    assert.deepEqual(pin().anchor, moved.anchor);
    assert.deepEqual(pin().confirmed?.anchor, target.anchor);
    assert.ok(store.confirm(added.id));
    assert.equal(pin().confirmed, undefined);
    assert.equal(store.confirm(added.id), false);
  });

  test("moving back clears the confirmed place, and repin confirms new lines", () => {
    const store = new PinStore();
    const { pin: added } = store.add(target);
    const pin = () => store.list()[0] as SelectionPin;
    store.reanchor(added.id, anchorSelection(symbolsOf(FILE), FILE, { start: 2, end: 3 }));
    store.reanchor(added.id, target);
    assert.equal(pin().confirmed, undefined);
    store.reanchor(added.id, anchorSelection(symbolsOf(FILE), FILE, { start: 2, end: 3 }));
    store.repin(added.id, anchorSelection(symbolsOf(FILE), FILE, { start: 4, end: 4 }));
    assert.equal(pin().confirmed, undefined);
    assert.equal(pin().anchor.startLine, 3);
  });

  test("round-trip through the file format", () => {
    const store = new PinStore();
    store.add(target);
    store.setNote(store.list()[0]?.id ?? "", "the logging line");
    store.reanchor(store.list()[0]?.id ?? "", anchorSelection(symbolsOf(FILE), FILE, { start: 2, end: 3 }));
    assert.ok((store.list()[0] as SelectionPin).confirmed);
    const parsed = parsePins(serializePins(store.list()));
    assert.ok(parsed.ok);
    assert.deepEqual(parsed.pins, store.list());
  });

  test("invalid anchors and hashes are rejected with a specific message", () => {
    const pinWith = (fields: object) => JSON.stringify({ version: 1, pins: [{ id: "x", type: "selection", ...structuredClone(target), ...fields }] });
    const error = (text: string) => {
      const result = parsePins(text);
      return result.ok ? "" : result.error;
    };
    assert.match(error(pinWith({ anchor: { container: [], startLine: 3, endLine: 2 } })), /anchor\.startLine/);
    assert.match(error(pinWith({ anchor: { container: "Service", startLine: 0, endLine: 0 } })), /anchor\.container/);
    assert.match(error(pinWith({ hashes: { selection: "abc" } })), /hashes/);
    assert.match(error(pinWith({ confirmed: { anchor: target.anchor } })), /confirmed.*hashes/);
  });
});
