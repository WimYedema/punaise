import { describe, test } from "node:test";
import assert from "node:assert/strict";
import { docComment, signatureLineCount } from "../src/index.js";

const doc = (before: string, symbol: string) => {
  const lines = symbol.split("\n");
  return docComment(before ? before.split("\n") : [], lines, signatureLineCount(lines));
};

describe("doc comments", () => {
  test("a JSDoc block directly above a symbol, without its markers", () => {
    const before = "import x from 'x';\n\n/**\n * Runs the job.\n *\n * @param id the job id\n */";
    assert.equal(doc(before, "function run(id: string) {\n}"), "Runs the job.\n\n@param id the job id");
    assert.equal(doc("  /** One line. */", "  run() {}"), "One line.");
  });

  test("plain block comments, line comments and separated comments are not documentation", () => {
    assert.equal(doc("/* not a doc */", "function a() {}"), undefined);
    assert.equal(doc("/** doc */\n// note", "function a() {}"), undefined);
    assert.equal(doc("/** doc */\n", "function a() {}"), undefined);
    assert.equal(doc("/** old */\nconst b = 1;\n/* plain */", "function a() {}"), undefined);
    assert.equal(doc("/** */", "function a() {}"), undefined, "empty");
  });

  test("a Python docstring after the signature, dedented", () => {
    const symbol = 'def run(self, factor: float = 1.5) -> float:\n    """Run it.\n\n    Uses *factor*.\n    """\n    return factor';
    assert.equal(doc("", symbol), "Run it.\n\nUses *factor*.");
    assert.equal(doc("", "@dataclass\nclass Simulation:\n    '''A queued simulation.'''\n\n    id: str"), "A queued simulation.");
    assert.equal(doc("", 'def f():\n    r"""Raw."""'), "Raw.");
  });

  test("Python functions without a docstring have none", () => {
    assert.equal(doc("", "def f():\n    x = 1\n    return x"), undefined);
    assert.equal(doc("", 'def f():\n    return """not a docstring"""'), undefined);
    assert.equal(doc("", 'def f():\n    """unterminated'), undefined);
  });
});
