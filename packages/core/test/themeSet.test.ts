import { describe, test } from "node:test";
import assert from "node:assert/strict";
import { PinStore, SCRATCH_ID, ThemeSet, parsePins, serializePins, type SymbolTarget } from "../src/index.js";

const run: SymbolTarget = { path: "sample.ts", symbol: { name: "run", kind: "method", container: ["SimulationService"] } };
const parse: SymbolTarget = { path: "sample.ts", symbol: { name: "parse", kind: "function", container: [] } };

describe("ThemeSet", () => {
  test("starts with Scratch, so pinning needs no setup", () => {
    const themes = new ThemeSet(new PinStore());
    assert.deepEqual(themes.list(), [{ id: SCRATCH_ID, name: "Scratch" }]);
    themes.pins.add(run);
    assert.equal(themes.toFile().themes[0]?.pins.length, 1);
  });

  test("each theme keeps its own pins and open cards across switches", () => {
    const themes = new ThemeSet(new PinStore());
    themes.pins.add(run);
    themes.setExpanded("simulation-service-run", true);
    const auth = themes.create("Authentication flow", "How does a login reach the session store?");
    assert.deepEqual(auth, { id: "authentication-flow", name: "Authentication flow", description: "How does a login reach the session store?" });
    assert.equal(themes.current().id, "authentication-flow");
    assert.deepEqual(themes.pins.list(), []);
    themes.pins.add(parse);
    themes.switchTo(SCRATCH_ID);
    assert.deepEqual(themes.pins.list().map((pin) => pin.id), ["simulation-service-run"]);
    assert.deepEqual([...themes.expanded()], ["simulation-service-run"]);
    themes.switchTo("authentication-flow");
    assert.deepEqual(themes.pins.list().map((pin) => pin.id), ["parse"]);
    assert.deepEqual([...themes.expanded()], []);
  });

  test("ids are unique and survive renaming", () => {
    const themes = new ThemeSet(new PinStore());
    themes.create("Auth");
    assert.equal(themes.create("auth").id, "auth-2");
    assert.equal(themes.rename("auth", "Login", ""), true);
    assert.deepEqual(themes.list()[1], { id: "auth", name: "Login" });
  });

  test("Scratch cannot be deleted; deleting the current theme switches to Scratch and undo restores it", () => {
    const themes = new ThemeSet(new PinStore());
    assert.equal(themes.delete(SCRATCH_ID), undefined);
    themes.create("One");
    themes.create("Two");
    themes.pins.add(run);
    themes.setExpanded("simulation-service-run", true);
    themes.switchTo("one");
    themes.switchTo("two");
    const deleted = themes.delete("two");
    assert.ok(deleted);
    assert.equal(themes.current().id, SCRATCH_ID);
    assert.deepEqual(themes.list().map((t) => t.id), [SCRATCH_ID, "one"]);
    themes.undoDelete(deleted);
    assert.deepEqual(themes.list().map((t) => t.id), [SCRATCH_ID, "one", "two"]);
    assert.equal(themes.current().id, "two");
    assert.deepEqual(themes.pins.list().map((pin) => pin.id), ["simulation-service-run"]);
    assert.deepEqual([...themes.expanded()], ["simulation-service-run"]);
  });

  test("themes, pins and open cards round-trip through the saved form", () => {
    const before = new ThemeSet(new PinStore());
    before.pins.add(parse);
    before.create("Simulation", "From request to result");
    before.pins.add(run);
    before.pins.add(parse);
    before.setExpanded("parse", true);
    before.setExpanded("gone", true);
    before.pins.move("parse", 0);
    const file = JSON.parse(JSON.stringify(before.toFile()));
    assert.deepEqual(file.themes[1].expanded, ["parse"], "open cards of missing pins are not saved");

    const after = new ThemeSet(new PinStore());
    assert.equal(after.load(file), undefined);
    assert.deepEqual(after.list(), before.list());
    assert.equal(after.current().id, "simulation");
    assert.deepEqual(after.pins.list(), before.pins.list());
    assert.deepEqual(after.pins.list().map((pin) => pin.id), ["parse", "simulation-service-run"], "a reordered theme keeps its order");
    assert.deepEqual([...after.expanded()], ["parse"]);
    after.switchTo(SCRATCH_ID);
    assert.deepEqual(after.pins.list().map((pin) => pin.id), ["parse"]);
  });

  test("unreadable saved themes are reported and change nothing", () => {
    const themes = new ThemeSet(new PinStore());
    themes.pins.add(run);
    assert.match(themes.load({ version: 2, themes: [] }) ?? "", /format/);
    assert.match(themes.load({ version: 1, current: "x", themes: [{ id: "x", name: "X", pins: [{ id: "y" }] }] }) ?? "", /Theme "X": Pin 1/);
    assert.equal(themes.pins.list().length, 1);
  });

  test("the export carries the theme's name and description", () => {
    const parsed = parsePins(serializePins([], { name: "Simulation", description: "From request to result" }));
    assert.deepEqual(parsed, { ok: true, pins: [], skipped: 0, name: "Simulation", description: "From request to result" });
    assert.deepEqual(parsePins('{"version":1,"pins":[]}'), { ok: true, pins: [], skipped: 0 });
  });
});
