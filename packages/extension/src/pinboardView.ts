import * as vscode from "vscode";
import { randomBytes } from "node:crypto";
import { PRODUCT_NAME, type Pin, type PinStore, type ThemeInfo, type ThemeSet } from "@punaise/core";
import { escapeHtml, openPin, renderCards, repinTarget, type RenderContext, type RenderedPins } from "./pinRenderer";
import { CodeHighlighter, StyleClasses } from "./highlighter";

export interface PinboardOptions {
  onPinCandidate?: (index: number) => void;
  /** Runs when the panel's Clear all link is clicked. */
  onClearAll?: () => void;
  /** Runs when the theme name in the header is clicked. */
  onPickTheme?: () => void;
  /** Runs after a pin is removed from the panel. */
  onRemoved?: () => void;
  /** The pin command's default keybinding, for the empty-state hint. */
  keybinding?: string;
  /** Remembers a dismissed empty-state hint across sessions. */
  state?: vscode.Memento;
}

const HINT_DISMISSED = "punaise.emptyHintDismissed";

/** Renders the pinboard. The webview only displays what the host gives it. */
export class PinboardViewProvider implements vscode.WebviewViewProvider {
  private view?: vscode.WebviewView;
  private readonly store: PinStore;
  private readonly highlighter = new CodeHighlighter();
  private context: RenderContext;
  /** Renders run one at a time, so results never arrive out of order. */
  private queue: Promise<void> = Promise.resolve();
  private strip = "";

  constructor(
    private readonly themes: ThemeSet,
    private readonly options: PinboardOptions = {},
  ) {
    this.store = themes.pins;
    this.context = this.newContext();
  }

  /** Replaces the candidate strip (PUN-022) without touching the cards. */
  setStrip(html: string): void {
    this.strip = html;
    if (this.view?.visible) void this.view.webview.postMessage({ type: "strip", html });
  }

  resolveWebviewView(view: vscode.WebviewView): void {
    this.view = view;
    view.webview.options = { enableScripts: true, localResourceRoots: [] };
    view.webview.onDidReceiveMessage((message: unknown) => this.onMessage(message));
    view.onDidChangeVisibility(() => {
      if (view.visible) void this.refresh();
    });
    view.onDidDispose(() => {
      if (this.view === view) this.view = undefined;
    });
    void this.refresh();
  }

  /** Re-renders the whole view, if it has been opened. */
  refresh(): Promise<void> {
    return this.enqueue(async () => {
      if (!this.view) return;
      this.context = this.newContext();
      const cards = await renderCards(this.store.list(), this.context);
      const content = { html: cards.map((card) => card.html).join("\n"), css: this.context.classes.css() };
      const hint = this.options.state?.get<boolean>(HINT_DISMISSED) ? undefined : this.options.keybinding;
      if (this.view) this.view.webview.html = renderPinboardHtml(randomBytes(16).toString("base64"), content, this.strip, hint, this.themes.current());
    });
  }

  /** Updates, in place, the cards of pins in a changed file whose code or resolution changed. */
  fileChanged(path: string): Promise<void> {
    return this.updateCards((pin) => pin.path === path);
  }

  private updateCards(which: (pin: Pin) => boolean): Promise<void> {
    return this.enqueue(async () => {
      if (!this.view?.visible) return; // a hidden view is re-rendered in full when shown again
      const cards = await renderCards(this.store.list().filter(which), this.context);
      if (cards.length > 0 && this.view) await this.view.webview.postMessage({ type: "cards", cards, css: this.context.classes.css() });
    });
  }

  /** Re-renders with the new colour theme. */
  themeChanged(): void {
    this.highlighter.reset();
    void this.refresh();
  }

  /** Shows the view without taking focus from the editor, opening it first if needed. */
  async reveal(viewId: string): Promise<void> {
    if (this.view) {
      this.view.show(true);
      return;
    }
    await vscode.commands.executeCommand(`${viewId}.focus`);
    await vscode.commands.executeCommand("workbench.action.focusActiveEditorGroup");
  }

  private newContext(): RenderContext {
    const onMoved = (id: string, target: Parameters<PinStore["reanchor"]>[1]) => void this.store.reanchor(id, target);
    return { highlighter: this.highlighter, classes: new StyleClasses(), expanded: this.themes.expanded(), shown: new Map(), onMoved };
  }

  /** Re-pins a changed selection to its current lines, or an ambiguous one to the copy at `line`. */
  private async repin(id: string, line?: number): Promise<void> {
    const pin = this.store.list().find((p) => p.id === id);
    const target = pin?.type === "selection" ? await repinTarget(pin, line) : undefined;
    if (target && this.store.repin(id, target)) await this.updateCards((p) => p.id === id);
  }

  private enqueue(task: () => Promise<void>): Promise<void> {
    this.queue = this.queue.then(task).catch((error: unknown) => console.error("Punaise: rendering failed", error));
    return this.queue;
  }

  /** The webview reports cards being opened or closed, so a re-render keeps them that way. */
  private onMessage(message: unknown): void {
    const m = message as { type?: unknown; id?: unknown; open?: unknown; index?: unknown; text?: unknown; to?: unknown; line?: unknown };
    if (m?.type === "pinCandidate" && typeof m.index === "number") return this.options.onPinCandidate?.(m.index);
    if (m?.type === "clearAll") return this.options.onClearAll?.();
    if (m?.type === "pickTheme") return this.options.onPickTheme?.();
    if (m?.type === "dismissHint") {
      void this.options.state?.update(HINT_DISMISSED, true).then(() => this.refresh());
      return;
    }
    if (typeof m?.id !== "string") return;
    if (m.type === "toggle") {
      this.themes.setExpanded(m.id, m.open === true);
    } else if (m.type === "move" && typeof m.to === "number") {
      this.store.move(m.id, m.to); // the webview has already moved the card, so nothing is re-rendered
    } else if (m.type === "open") {
      const pin = this.store.list().find((p) => p.id === m.id);
      if (pin) void openPin(pin);
    } else if (m.type === "note" && typeof m.text === "string" && this.store.setNote(m.id, m.text)) {
      this.context.shown.delete(m.id); // re-send the card even when the note did not change, to end editing
      void this.updateCards((pin) => pin.id === m.id);
    } else if (m.type === "confirm" && this.store.confirm(m.id)) {
      void this.updateCards((pin) => pin.id === m.id);
    } else if (m.type === "repin") {
      void this.repin(m.id, typeof m.line === "number" ? m.line : undefined);
    } else if (m.type === "remove" && this.store.remove(m.id)) {
      this.themes.setExpanded(m.id, false);
      this.options.onRemoved?.();
      void this.refresh();
    }
  }
}

/**
 * The script reports open/closed cards and link clicks, keeps the scroll position across
 * re-renders, and swaps in cards the host re-rendered. Listeners are delegated, so swapped-in
 * cards work without rebinding.
 */
const SCRIPT = `
const vscode = acquireVsCodeApi();
window.scrollTo(0, (vscode.getState() || {}).scrollY || 0);
addEventListener("scroll", () => vscode.setState({ scrollY: window.scrollY }));
document.addEventListener("toggle", (event) => {
  const card = event.target;
  if (card instanceof HTMLDetailsElement && card.dataset.id) vscode.postMessage({ type: "toggle", id: card.dataset.id, open: card.open });
}, true);
let focusAfterSave;
function editNote(button) {
  const card = button.closest("[data-id]");
  const id = card.dataset.id;
  const row = card.querySelector(".note-row");
  const input = document.createElement("input");
  input.className = "note-edit";
  input.maxLength = 200;
  input.value = row ? row.textContent : "";
  input.setAttribute("aria-label", "Note (Enter saves, Escape cancels)");
  const editRow = document.createElement("div");
  editRow.className = "note-row";
  editRow.append(input);
  if (row) row.replaceWith(editRow);
  else card.querySelector(".header").after(editRow);
  let done = false;
  const cancel = () => {
    if (done) return;
    done = true;
    if (row) editRow.replaceWith(row);
    else editRow.remove();
    button.focus();
  };
  // Keys and clicks in the field must not reach the card's summary, which would toggle the card.
  input.addEventListener("keydown", (event) => {
    event.stopPropagation();
    if (event.key === "Escape") {
      event.preventDefault();
      cancel();
    } else if (event.key === "Enter" && !done) {
      event.preventDefault();
      done = true;
      focusAfterSave = id;
      vscode.postMessage({ type: "note", id, text: input.value });
    }
  });
  input.addEventListener("keyup", (event) => event.preventDefault());
  input.addEventListener("blur", cancel);
  input.focus();
}
document.addEventListener("click", (event) => {
  if (event.target instanceof Element && event.target.closest(".note-edit")) {
    event.preventDefault();
    return;
  }
  const button = event.target instanceof Element && event.target.closest("button[data-candidate], button[data-open], button[data-remove], button[data-action], button[data-dismiss], button[data-note], button[data-confirm], button[data-repin], button[data-pick]");
  if (!button) return;
  event.preventDefault(); // buttons in a card header must not toggle the card
  event.stopPropagation();
  const data = button.dataset;
  if (data.candidate !== undefined) vscode.postMessage({ type: "pinCandidate", index: Number(data.candidate) });
  else if (data.open) vscode.postMessage({ type: "open", id: data.open });
  else if (data.remove) vscode.postMessage({ type: "remove", id: data.remove });
  else if (data.note) editNote(button);
  else if (data.confirm) vscode.postMessage({ type: "confirm", id: data.confirm });
  else if (data.repin) vscode.postMessage({ type: "repin", id: data.repin });
  else if (data.pick) vscode.postMessage({ type: "repin", id: data.pick, line: Number(data.line) });
  else if (data.action) vscode.postMessage({ type: data.action });
  else vscode.postMessage({ type: "dismissHint" });
}, true);
// Reordering: the card is moved here first, so focus and open state stay, then the host is told its new index.
function reportMove(card) {
  vscode.postMessage({ type: "move", id: card.dataset.id, to: [...document.querySelectorAll(".pin")].indexOf(card) });
}
let dragged;
function dropTarget(event) {
  const card = event.target instanceof Element && event.target.closest(".pin");
  if (!dragged || !card || card === dragged) return undefined;
  const box = card.getBoundingClientRect();
  return { card, after: event.clientY > box.top + box.height / 2 };
}
function clearIndicator() {
  for (const card of document.querySelectorAll(".drop-before, .drop-after")) card.classList.remove("drop-before", "drop-after");
}
document.addEventListener("dragstart", (event) => {
  dragged = event.target instanceof Element && event.target.closest("[draggable]") ? event.target.closest(".pin") : undefined;
  if (!dragged) return;
  event.dataTransfer.effectAllowed = "move";
  event.dataTransfer.setData("application/x-punaise-pin", dragged.dataset.id);
});
document.addEventListener("dragover", (event) => {
  const target = dropTarget(event);
  clearIndicator();
  if (!target) return;
  event.preventDefault();
  event.dataTransfer.dropEffect = "move";
  target.card.classList.add(target.after ? "drop-after" : "drop-before");
});
document.addEventListener("drop", (event) => {
  const target = dropTarget(event);
  clearIndicator();
  if (!target) return;
  event.preventDefault();
  if (target.after) target.card.after(dragged);
  else target.card.before(dragged);
  reportMove(dragged);
});
document.addEventListener("dragend", () => {
  dragged = undefined;
  clearIndicator();
});
document.addEventListener("keydown", (event) => {
  if (!event.altKey || (event.key !== "ArrowUp" && event.key !== "ArrowDown")) return;
  const card = event.target instanceof Element && event.target.closest("[draggable]") && event.target.closest(".pin");
  if (!card) return;
  event.preventDefault();
  const up = event.key === "ArrowUp";
  const sibling = up ? card.previousElementSibling : card.nextElementSibling;
  if (!sibling?.classList.contains("pin")) return;
  const focused = document.activeElement;
  if (up) sibling.before(card);
  else sibling.after(card);
  focused?.focus(); // moving an element in the DOM drops its focus
  reportMove(card);
});
addEventListener("message", (event) => {
  if (event.data?.type === "strip") document.getElementById("strip").innerHTML = event.data.html;
  if (event.data?.type !== "cards") return;
  document.getElementById("tokens").textContent = event.data.css;
  for (const card of event.data.cards) {
    const element = document.querySelector('[data-id="' + CSS.escape(card.id) + '"]');
    if (element) element.outerHTML = card.html;
    if (card.id === focusAfterSave) {
      focusAfterSave = undefined;
      document.querySelector('[data-id="' + CSS.escape(card.id) + '"] [data-note]')?.focus();
    }
  }
});`;

/** Strict CSP: only nonce-tagged style and script, no other sources, no network. */
export function renderPinboardHtml(nonce: string, content: RenderedPins = { html: "", css: "" }, strip = "", keybinding?: string, theme?: ThemeInfo): string {
  const csp = `default-src 'none'; style-src 'nonce-${nonce}'; script-src 'nonce-${nonce}';`;
  const hint = keybinding
    ? `<p class="empty">Put the cursor in a function or class and click it above, or press <kbd>${keybinding}</kbd>. Select lines first to pin just those.
  <button class="link" data-dismiss="hint">Don't show again</button></p>`
    : "<p>No pins yet.</p>";
  const body = content.html ? `<div class="toolbar"><button class="link" data-action="clearAll">Clear all</button></div>
  ${content.html}` : hint;
  return `<!DOCTYPE html>
<html lang="en">
<head>
  <meta charset="UTF-8">
  <meta http-equiv="Content-Security-Policy" content="${csp}">
  <meta name="viewport" content="width=device-width, initial-scale=1.0">
  <style nonce="${nonce}">
    body { font-family: var(--vscode-font-family); color: var(--vscode-foreground); padding: 0 8px; }
    h1 { font-size: 1.1em; font-weight: 600; }
    h1 .link { font-weight: inherit; color: var(--vscode-foreground); }
    .description { margin: -6px 0 8px; font-size: 0.9em; overflow-wrap: anywhere; }
    p { color: var(--vscode-descriptionForeground); }
    .pin { margin: 0 0 6px; border: 1px solid var(--vscode-widget-border, var(--vscode-panel-border)); border-radius: 4px;
      background: var(--vscode-editor-background); overflow: hidden; }
    summary { cursor: pointer; list-style: none; }
    summary::-webkit-details-marker { display: none; }
    .header { display: flex; flex-wrap: wrap; align-items: baseline; gap: 2px 6px; padding: 4px 6px;
      background: var(--vscode-sideBarSectionHeader-background, transparent); }
    .header::before { content: "▸"; color: var(--vscode-descriptionForeground); }
    details[open] .header::before { content: "▾"; }
    .unresolved .header::before { content: "!"; color: var(--vscode-errorForeground); }
    .selection .header::before { content: "≡"; }
    .moved { padding: 0 2px; border: none; background: none; font: inherit; font-size: 0.85em; cursor: pointer; color: var(--vscode-descriptionForeground); }
    .moved:hover { color: var(--vscode-textLink-activeForeground); }
    .moved:focus-visible { outline: 1px solid var(--vscode-focusBorder); }
    .changed-badge { font-size: 0.85em; color: var(--vscode-editorWarning-foreground, var(--vscode-errorForeground)); }
    .actions { padding: 0 6px 4px; font-size: 0.9em; color: var(--vscode-descriptionForeground); }
    .name { font-weight: 600; overflow-wrap: anywhere; }
    .kind, .path { color: var(--vscode-descriptionForeground); font-size: 0.9em; }
    .path { min-width: 0; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
    .open, .remove, .link { padding: 0 2px; border: none; background: none; font: inherit; cursor: pointer;
      color: var(--vscode-textLink-foreground); }
    .open { margin-left: auto; }
    .remove { color: var(--vscode-descriptionForeground); }
    .open:hover, .remove:hover, .link:hover { color: var(--vscode-textLink-activeForeground); }
    .pin.drop-before { box-shadow: 0 -3px 0 var(--vscode-focusBorder); }
    .pin.drop-after { box-shadow: 0 3px 0 var(--vscode-focusBorder); }
    .unresolved > .header:focus-visible, .selection > .header:focus-visible { outline: 1px solid var(--vscode-focusBorder); outline-offset: -1px; }
    .open:focus-visible, .remove:focus-visible, .link:focus-visible { outline: 1px solid var(--vscode-focusBorder); }
    kbd { font-family: var(--vscode-editor-font-family); padding: 0 3px; border: 1px solid var(--vscode-widget-border, var(--vscode-panel-border)); border-radius: 3px; }
    .code { margin: 0; padding: 4px 6px; overflow-x: auto; white-space: pre; tab-size: 4; line-height: 1.4;
      font-family: var(--vscode-editor-font-family); font-size: var(--vscode-editor-font-size); color: var(--vscode-editor-foreground); }
    details[open] .signature { display: none; }
    .body { max-height: 20em; overflow: auto; }
    .doc { padding: 0 6px 4px; font-size: 0.9em; color: var(--vscode-descriptionForeground); overflow-wrap: anywhere; }
    .doc p, .doc ul, .doc pre { margin: 2px 0; color: inherit; }
    .doc ul { padding-left: 1.4em; }
    .doc code, .doc pre { font-family: var(--vscode-editor-font-family); }
    .doc pre { white-space: pre-wrap; }
    .note { margin: 0; padding: 4px 6px; color: var(--vscode-errorForeground); }
    .add-note { margin-left: auto; font-size: 0.9em; opacity: 0; }
    .add-note + .open { margin-left: 0; }
    .pin:hover .add-note, .add-note:focus { opacity: 1; }
    .note-row { padding: 0 6px 4px; }
    .note-text { display: block; width: 100%; padding: 0; border: none; background: none; text-align: left; cursor: text;
      font: inherit; font-size: 0.9em; color: var(--vscode-descriptionForeground); overflow-wrap: anywhere; }
    .note-text:focus-visible { outline: 1px solid var(--vscode-focusBorder); }
    .note-edit { box-sizing: border-box; width: 100%; padding: 1px 4px; font: inherit; font-size: 0.9em;
      color: var(--vscode-input-foreground); background: var(--vscode-input-background); border: 1px solid var(--vscode-input-border, transparent); }
    .note-edit:focus { outline: 1px solid var(--vscode-focusBorder); outline-offset: -1px; }
    .toolbar { display: flex; justify-content: flex-end; margin: -6px 0 4px; font-size: 0.9em; }
    .strip { display: flex; flex-wrap: wrap; align-items: center; gap: 4px; min-height: 1.6em; margin: 0 0 8px; }
    .strip .hint { color: var(--vscode-descriptionForeground); font-size: 0.9em; }
    .chip { padding: 1px 8px; border: 1px solid transparent; border-radius: 10px; font: inherit; font-size: 0.9em; cursor: pointer;
      background: var(--vscode-button-secondaryBackground); color: var(--vscode-button-secondaryForeground); overflow-wrap: anywhere; }
    .chip:hover { background: var(--vscode-button-secondaryHoverBackground); }
    .chip:focus-visible { outline: 1px solid var(--vscode-focusBorder); }
    .chip.pinned { background: none; border-color: var(--vscode-widget-border, var(--vscode-panel-border)); color: var(--vscode-descriptionForeground); }
    .chip.pinned::before { content: "✓ "; }
  </style>
  <style nonce="${nonce}" id="tokens">${content.css}</style>
</head>
<body>
  ${renderHeader(theme)}
  <div id="strip" class="strip">${strip}</div>
  ${body}
  <script nonce="${nonce}">${SCRIPT}</script>
</body>
</html>`;
}

/** The current theme's name, which opens the theme picker, and its description. */
function renderHeader(theme: ThemeInfo | undefined): string {
  if (!theme) return `<h1>${PRODUCT_NAME}</h1>`;
  const name = `<h1><button class="link" data-action="pickTheme" title="Switch, create, rename or delete themes">${escapeHtml(theme.name)} ▾</button></h1>`;
  return theme.description ? `${name}
  <p class="description">${escapeHtml(theme.description)}</p>` : name;
}
