import { escapeHtml } from "./pinRenderer";

/**
 * Renders documentation Markdown as safe HTML: paragraphs, bullet lists, fenced code, headings and
 * inline code, bold and italics. All text is escaped before any markup is added, so raw HTML in the
 * documentation shows as text, and links and images become their text: nothing can run or load.
 */
export function renderDocMarkdown(markdown: string): string {
  const blocks: string[] = [];
  let paragraph: string[] = [];
  let list: string[] = [];
  let code: string[] | undefined;
  const flush = () => {
    if (paragraph.length) blocks.push(`<p>${inline(paragraph.join(" "))}</p>`);
    if (list.length) blocks.push(`<ul>${list.map((item) => `<li>${inline(item)}</li>`).join("")}</ul>`);
    paragraph = [];
    list = [];
  };
  for (const line of markdown.split("\n")) {
    if (code) {
      if (/^\s*(```|~~~)/.test(line)) {
        blocks.push(`<pre>${escapeHtml(code.join("\n"))}</pre>`);
        code = undefined;
      } else code.push(line);
      continue;
    }
    const trimmed = line.trim();
    const bullet = trimmed.match(/^[-*+]\s+(.*)$/);
    if (/^(```|~~~)/.test(trimmed)) {
      flush();
      code = [];
    } else if (!trimmed) flush();
    else if (/^#{1,6}\s/.test(trimmed)) {
      flush();
      blocks.push(`<p><strong>${inline(trimmed.replace(/^#+\s+/, ""))}</strong></p>`);
    } else if (bullet) {
      if (paragraph.length) flush();
      list.push(bullet[1] ?? "");
    } else if (trimmed.startsWith("@")) {
      flush();
      paragraph.push(trimmed);
    } else if (list.length) list[list.length - 1] += ` ${trimmed}`;
    else paragraph.push(trimmed);
  }
  if (code) blocks.push(`<pre>${escapeHtml(code.join("\n"))}</pre>`);
  flush();
  return blocks.join("");
}

/** Escapes a line, then adds inline markup. Inline code is set aside first so its content stays literal. */
function inline(text: string): string {
  const codes: string[] = [];
  const marked = text
    .replace(/`([^`]+)`/g, (_, content: string) => `${CODE}${codes.push(content) - 1}${CODE}`)
    .replace(/!?\[([^\]]*)\]\((?:[^()]|\([^()]*\))*\)/g, "$1")
    .replace(/\{@link\s+([^}|\s]+)(?:[\s|]+([^}]*))?\}/g, (_, target: string, label?: string) => label?.trim() || target);
  return escapeHtml(marked)
    .replace(/\*\*([^*]+)\*\*/g, "<strong>$1</strong>")
    .replace(/(^|[^\w*])[*_]([^*_]+)[*_](?![\w*])/g, "$1<em>$2</em>")
    .replace(CODE_SLOT, (_, index: string) => `<code>${escapeHtml(codes[Number(index)] ?? "")}</code>`);
}

/** Marks where inline code was set aside; a private-use character that documentation will not contain. */
const CODE = "";
const CODE_SLOT = new RegExp(`${CODE}(\\d+)${CODE}`, "g");
