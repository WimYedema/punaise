/**
 * A symbol's documentation, taken from its source text: a JSDoc-style block comment that directly
 * precedes the symbol, or else a Python docstring as the first statement after the signature.
 * `before` holds the lines above the symbol, `lines` its own lines, and `signatureLines` how many of
 * those make up the signature. Returns the text with comment markers removed, or undefined.
 */
export function docComment(before: readonly string[], lines: readonly string[], signatureLines: number): string | undefined {
  return blockComment(before) ?? docstring(lines.slice(signatureLines));
}

function blockComment(before: readonly string[]): string | undefined {
  const end = before.length - 1;
  if (!before[end]?.trimEnd().endsWith("*/")) return undefined;
  let start = end;
  while (start >= 0 && !before[start]?.trimStart().startsWith("/*")) start--;
  if (!before[start]?.trimStart().startsWith("/**")) return undefined;
  const text = before.slice(start, end + 1).join("\n").trim().slice(3, -2);
  const body = text.split("\n").map((line) => line.replace(/^\s*\* ?/, ""));
  return nonEmpty(body);
}

const DOCSTRING_START = /^\s*[rRuU]?("""|''')/;

function docstring(rest: readonly string[]): string | undefined {
  const first = rest.findIndex((line) => line.trim() !== "");
  const opening = rest[first]?.match(DOCSTRING_START);
  if (!opening?.[1]) return undefined;
  const quote = opening[1];
  const collected: string[] = [];
  let line = (rest[first] ?? "").slice(opening[0].length);
  for (let i = first; i < rest.length; line = rest[++i] ?? "") {
    const close = line.indexOf(quote);
    if (close >= 0) {
      collected.push(line.slice(0, close));
      return nonEmpty(dedent(collected));
    }
    collected.push(line);
  }
  return undefined;
}

/** Removes the common indentation of every line after the first, as Python's `inspect.cleandoc` does. */
function dedent(lines: string[]): string[] {
  const rest = lines.slice(1).filter((line) => line.trim());
  const indent = Math.min(...rest.map((line) => line.length - line.trimStart().length));
  return [lines[0]?.trim() ?? "", ...lines.slice(1).map((line) => line.slice(Number.isFinite(indent) ? indent : 0))];
}

function nonEmpty(lines: string[]): string | undefined {
  const text = lines.map((line) => line.trimEnd()).join("\n").trim();
  return text || undefined;
}
