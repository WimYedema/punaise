# Punaise: Backlog

This is the prioritized, estimated list of work for Punaise. It covers Phase 0 in detail and Phase 1 in outline. Later phases live in [roadmap.md](roadmap.md) until they are ready to be broken down.

Agents working on this repository follow the rules in [AGENTS.md](../AGENTS.md). The short version: **one item at a time, stay inside its description, respect its estimate, and escalate instead of improvising.**

## How to read this backlog

- **Order is priority.** Work top to bottom within a phase. Do not start an item whose dependencies are not `done`.
- **Status:** `todo`, `doing`, `blocked`, `done`. Only one item is `doing` at a time.
- **Ready:** an item is ready to build only if it has a description, acceptance criteria, an estimate and a tier. Items marked *Not ready* must be refined by a human first.
- **Owner:** `agent` items can be built by a coding agent. `human` items need a person (decisions, validation, testing on real work).

### Versions

Each phase has its own minor version of the extension: Phase 0 is `0.1.x`, Phase 1 is `0.2.x`, Phase 2 is `0.3.x`, and so on. The first item of a phase that changes the extension bumps the minor version; fixes within a phase bump the patch version. `packages/core` keeps the same version as the extension.

### Estimates

Estimates are size budgets an agent can check against while working, not hours.

| Size | Scope | Changed lines (excluding tests) | Files touched |
| --- | --- | --- | --- |
| **XS** | One small change, one focused session | up to ~50 | 1–2 |
| **S** | One focused session | up to ~150 | up to 4 |
| **M** | Two or three sessions | up to ~400 | up to 8 |
| **L** | Too big: split before starting | — | — |

**Spikes** are timeboxed experiments. Their deliverable is a short written finding in `docs/spikes/`, not production code. Spike code may be thrown away.

Configuration and boilerplate files (package manifests, tsconfig, lint, bundler and test-runner config, lock files) do not count toward the file budget.

**Escalate at 1.5×:** if an item is about to exceed 1.5 times its line or file budget, stop and escalate (see [AGENTS.md](../AGENTS.md#escalation)).

### Model tiers

Each agent item has a **Tier** saying how capable a model it needs. Tiers name capabilities, not models; [AGENTS.md](../AGENTS.md#model-tiers) maps them to current models, so switching models is a one-line change there.

| Tier | Use for |
| --- | --- |
| **standard** | Well-specified items with clear acceptance criteria and tests to check them |
| **strong** | Items that set conventions or shape the schema, spikes, subtle logic (performance, edge cases), and re-runs of items a standard agent could not finish |

When choosing a tier: if a mistake would be cheap to spot and fix, use `standard`; if it would spread into later items, use `strong`.

## Decisions needed

These came out of the [user journeys](journeys.md) and must be settled by a human before the items that depend on them are refined.

| ID | Decision | Affects | Status |
| --- | --- | --- | --- |
| D-1 | Add pin notes and lead status (open / ruled out / confirmed) as optional pin fields in schema v1? | Schema v1, PUN-016, PUN-018 | notes decided 2026-11-27: yes, optional plain text; lead status still open |
| D-2 | Add an optional `"status": "draft"` field on themes, with `validate` warning when a draft is about to merge? | Schema v1, Phase 2 | open |
| D-3 | Should `validate` warn by default and fail only for themes marked as maintained? | Phase 2 CLI | open |
| D-4 | Add a simple "Pin with neighbours" action in Phase 1 or 2, before full Phase 3 suggestions? | Phase 1–2 scope | open |
| D-5 | Guardrail: a note is a short line attached to a pin, and nothing requires one. Adopt as a product principle? | All note features | adopted 2026-11-27 (vision principle 9) |
| D-6 | Must a symbol's `kind` match for a pin to count as resolved, or only name and container chain, with kind as a tie-breaker? Kinds vary by language server and change on refactors such as function → `const` arrow ([symbol identity spike](spikes/symbol-identity.md)). | design.md resolution states, PUN-004, PUN-008 | decided 2026-11-20: name and container chain must match; kind is a tie-breaker |
| D-7 | How are selection pins anchored so they survive edits: enclosing symbol plus line offsets, a text fingerprint of the selection, or both? | PUN-031, PUN-033, pin format | decided 2026-11-27: both. An anchor (innermost enclosing symbol, or the file, plus line offsets from its first line) and three whitespace-stripped hashes (the selection, 2 lines before, 2 after). The selection hash alone decides whether the content changed; context and offset only choose between copies. Moves are followed and flagged with a small glyph until dismissed (amended 2026-11-27); changes are detected and shown, never repaired without the user ([design.md](design.md#selection-pins)) |

## Phase 0: Validation prototype

Goal: an in-memory pinboard with live, theme-matched code in the right-hand side bar. Gate: the pinboard is repeatedly useful without themes or AI ([roadmap](roadmap.md#phase-0-validation-prototype)).

### PUN-001 Scaffold the extension

- **Status:** done · **Owner:** agent · **Tier:** strong · **Estimate:** M (re-sized from S, see note) · **Depends on:** —
- **Description:** Create a TypeScript VS Code extension with a strict `tsconfig`, a bundler (esbuild), linting, and a test runner (`@vscode/test-cli` for integration tests, a plain unit-test runner for core code). Use npm workspaces with two packages: `packages/core` (no `vscode` imports) and `packages/extension`. Contribute a view container to the **secondary side bar**, with a `when`-clause fallback to the activity bar for editors without secondary side bar support. The container holds one `WebviewView` that shows "Punaise" and an empty-state message.
- **Acceptance criteria:**
  - `npm install`, `npm run build`, `npm test` and `npm run lint` all succeed from a clean clone.
  - Running the extension in the Extension Development Host shows the Punaise view on the right-hand side.
  - The webview uses a strict Content Security Policy and has no network access.
  - `packages/core` builds and tests without `vscode` installed.
- **Out of scope:** commands, pins, highlighting, CI configuration, publishing.
- **Note:** Re-sized from S to M before starting: a scaffold is mostly config files (~240 lines, 17 files). The fallback switches on VS Code 1.106 via the `punaise.noSecondarySidebar` context key.

### PUN-002 Spike: theme-matched highlighting in a webview

- **Status:** done · **Owner:** agent · **Tier:** strong · **Estimate:** S (timebox: one session) · **Depends on:** PUN-001
- **Description:** Find out whether code in the webview can be highlighted so that it looks like the editor. Try Shiki in the webview, mapping the active VS Code colour theme to a Shiki theme. Check light, dark and high-contrast themes, and how the result reacts to a theme change.
- **Acceptance criteria:**
  - `docs/spikes/highlighting.md` records: the approach, what worked, what did not, bundle-size impact, and a recommendation.
  - Screenshots or a clear description for at least three built-in themes.
- **Out of scope:** production-quality rendering; it is built in PUN-006.
- **Note:** Recommends Shiki in the extension host (not the webview) with the active theme file and VS Code's own grammars. PUN-006 needs approval for `shiki` as a runtime dependency. Spike code is on branch `spike/pun-002-highlighting`.

### PUN-003 Spike: symbol container chains from language servers

- **Status:** done · **Owner:** agent · **Tier:** strong · **Estimate:** S (timebox: one session) · **Depends on:** PUN-001
- **Description:** Check whether `vscode.executeDocumentSymbolProvider` returns enough structure to build the symbol identity in [design.md](design.md#example-theme): name, kind and the chain of enclosing symbols. Test with the TypeScript language service and with Pylance on small sample files containing classes, nested functions, overloads (TypeScript) and decorated functions (Python).
- **Acceptance criteria:**
  - `docs/spikes/symbol-identity.md` records what each language server returns, gaps found, and whether the identity model needs to change.
  - Sample files used for the spike are kept under `test-fixtures/`.
- **Out of scope:** changes to the schema itself. If the model needs to change, escalate.
- **Note:** No schema change needed; the spike proposes resolution rules for overloads, pinnable symbols and readiness, and raises D-6 on kind matching. Fixtures are under `test-fixtures/symbols/`, which is excluded from lint.

### PUN-004 Core pin model

- **Status:** done · **Owner:** agent · **Tier:** strong · **Estimate:** S · **Depends on:** PUN-001, PUN-003
- **Description:** In `packages/core`, define the pin types for symbol pins (path hint, name, kind, container chain, optional fingerprint) and an in-memory pin store (add, remove, list, ordered). Follow the field names in [design.md](design.md#example-theme).
- **Acceptance criteria:**
  - Types and store are covered by unit tests, including ordering and duplicate pins.
  - No `vscode` imports in `packages/core`.
- **Out of scope:** persistence, themes, resolution against live documents.
- **Note:** `kind` uses lowerCamelCase LSP symbol kind names. A duplicate is the same path, name, container and kind (D-6). Ids are generated as kebab-case container and name, with `-2` on collision.

### PUN-005 Command: Pin Current Symbol

- **Status:** done · **Owner:** agent · **Tier:** standard · **Estimate:** M · **Depends on:** PUN-004
- **Description:** Register `Punaise: Pin Current Symbol` with a default keybinding. It finds the smallest document symbol containing the cursor, builds a pin from it, adds it to the store, and reveals the Punaise view. Pinning the same symbol twice does not create a duplicate.
- **Acceptance criteria:**
  - Works in TypeScript and Python files with their language servers installed.
  - If no symbol provider is available, or the language server is still loading, the user gets a clear, specific message rather than silence.
  - If the cursor is not inside a symbol, the user gets a clear message.
  - Integration test covers pinning in a TypeScript fixture.
- **Out of scope:** selection pins, rendering beyond the pin's name (PUN-006).
- **Note:** Default keybinding `Alt+P` (`Cmd+Alt+P` on macOS); `Ctrl+Alt+P` was dropped because Ctrl+Alt acts as AltGr on many Windows layouts. Symbol choice lives in core (`symbolAtPosition`) and skips parameters and locals. Retries up to 10 s while a language server starts. Python with Pylance verified manually with the PUN-003 setup; the automated test covers TypeScript only, as specified.

### PUN-006 Render pins: header, signature and code views

- **Status:** done · **Owner:** agent · **Tier:** standard · **Estimate:** M · **Depends on:** PUN-002, PUN-005
- **Description:** Render each pin in the webview as a collapsible card. The header shows name, kind and relative path. Collapsed, a card shows the signature; expanded, it shows the full code, highlighted using the approach recommended in PUN-002. The extension host sends rendered data to the webview; the webview never reads files.
- **Acceptance criteria:**
  - Five or more pins stay readable in a narrow side bar.
  - Highlighting follows the active colour theme, including after a theme change.
  - Long bodies scroll inside the card rather than stretching the panel.
- **Out of scope:** documentation view, reordering, persistence.
- **Note:** Cards use `<details>`; a small nonce-tagged script reports open/closed cards to the host and keeps the scroll position, because re-rendering would otherwise collapse cards. The webview still has no file access. Signatures come from a line heuristic in core (`signatureLineCount`); symbols are found with core `findSymbol` (name and container, kind and then largest range break ties). Narrow-panel readability checked with screenshots at 280 px.
- **Note:** Approved: set `module` to `Node20` in the extension's tsconfig (`moduleResolution` stays `Node16`) (see [highlighting spike](spikes/highlighting.md#recommendation-for-pun-006)). Adding `shiki` as a runtime dependency still needs approval.

### PUN-007 Navigate from pin to source

- **Status:** done · **Owner:** agent · **Tier:** standard · **Estimate:** XS · **Depends on:** PUN-006
- **Description:** Each card header has a small "open in editor" link. Clicking it opens the file in the editor and reveals the symbol's range. Clicking the rest of the header keeps expanding and collapsing the card.
- **Acceptance criteria:**
  - Clicking the link opens the right file at the right symbol, in the active editor group, without toggling the card.
  - For a pin shown as not found, the link opens the file, or explains that the file is missing.
- **Out of scope:** opening in a split, peek views.
- **Note:** Changed before starting, at the human's request: navigation moved from the header to a separate `↗` link so the header keeps toggling the card. The symbol is re-resolved on click.

### PUN-008 Keep pins live

- **Status:** done · **Owner:** agent · **Tier:** strong · **Estimate:** M · **Depends on:** PUN-006
- **Description:** When a pinned file changes, re-resolve its pins (debounced, around 200 ms) and update the webview. Resolution uses the path hint first, then name, kind and container chain. A pin that cannot be resolved is shown as unresolved, not removed.
- **Acceptance criteria:**
  - Editing a pinned function updates its card without a manual refresh.
  - Renaming a pinned function shows it as unresolved; undoing the rename resolves it again.
  - Typing in a large file does not make the editor sluggish.
- **Out of scope:** the full set of resolution states and repair proposals (Phase 2).
- **Note:** Only cards whose source text or resolution changed are re-highlighted and swapped in place; highlighting starts at the symbol's top-level ancestor, so cost follows the class size, not the file (Shiki takes about 0.1 ms per line). On a 5000-line file an update takes about 100 ms, mostly the language server's symbol request. Highlighting can go stale if code above the symbol inside the same top-level declaration changes how the grammar reads it (rare).

### PUN-022 Pin candidate strip

- **Status:** done · **Owner:** agent · **Tier:** standard · **Estimate:** S · **Depends on:** PUN-005, PUN-006
- **Description:** A single line at the top of the panel shows the symbol under the cursor and its enclosing symbols as chips, for example `SimulationService › run`. Clicking a chip pins that symbol, so pinning needs neither the shortcut nor a context menu. The strip updates about 200 ms after the cursor stops, reusing the symbol lookup from PUN-005 and skipping parameters and locals as described in the [symbol identity spike](spikes/symbol-identity.md#does-the-identity-model-need-to-change). Chips for symbols that are already pinned show as pinned. Chips can be command links, so the webview stays script-free; only the pin command may be enabled as a command URI.
- **Acceptance criteria:**
  - Moving the cursor into a method shows the method and its class as chips; clicking either pins it.
  - An already pinned symbol shows as pinned and does not create a duplicate when clicked.
  - With the cursor outside any symbol, or in a file without a symbol provider, the strip shows a short hint instead of chips.
  - The strip never reorders or changes existing pin cards, and typing in a large file stays responsive.
  - Integration test covers pinning from the strip in a TypeScript fixture.
- **Out of scope:** symbols near the cursor (PUN-023), callers, callees or references, keyboard navigation of chips.
- **Note:** Chips post a message to the host (like the open link) rather than using command URIs, since the webview already has a nonce-tagged script. The strip never waits for a language server; while one is starting it shows a hint and fills in on the next cursor move.

### PUN-009 Remove pins and empty state

- **Status:** done · **Owner:** agent · **Tier:** standard · **Estimate:** XS · **Depends on:** PUN-006, PUN-022
- **Description:** Each card has a remove action. When there are no pins, the panel shows the candidate strip (PUN-022) and a single call to action: put the cursor in a function and click it in the strip, or press the pin shortcut (showing its default keybinding: VS Code does not tell extensions about rebindings). The hint has a "Don't show again" link, remembered across sessions.
- **Acceptance criteria:** Removing the last pin shows the empty state; the empty state shows the default keybinding for the platform; after "Don't show again" the hint stays hidden.
- **Out of scope:** undo for removal.
- **Note:** Changed before starting, with the human: VS Code gives extensions no way to read a rebound keybinding, so the hint shows the manifest default and can be dismissed (stored in `globalState`).

### PUN-010 Phase 0 validation

- **Status:** done · **Owner:** human · **Tier:** — · **Estimate:** 3 sessions of real work · **Depends on:** PUN-001 to PUN-009, PUN-022
- **Description:** Use the prototype on two real repositories (one TypeScript, one Python, 50k–500k lines) during real investigations. Record findings in `docs/validation/phase-0.md`, answering:
  1. Do pinned symbols stay useful after the initial investigation?
  2. Is the side bar better than split editors and open tabs?
  3. Which view is used most: signature or code?
  4. What friction came up, and what was missing?
  5. Would pasting this set of pins into an agent have helped on the task?
- **Acceptance criteria:** A written go/no-go decision for Phase 1, and an updated Phase 1 section in this backlog.
- **Note:** GO on 2026-11-27; see [Phase 0 validation](validation/phase-0.md). Sessions and repository sizes were not recorded, and lasting usefulness could only be judged within a session because pins were not yet persisted.

### PUN-026 CI on GitHub Actions

- **Status:** done · **Owner:** agent · **Tier:** standard · **Estimate:** S · **Depends on:** PUN-001
- **Description:** On every push to `main` and every pull request, run `npm ci`, build, lint, and the unit and integration tests on Linux (integration tests under `xvfb`) and Windows. Keep the packaged `punaise.vsix` from the Linux run as a downloadable artifact.
- **Acceptance criteria:**
  - A push to `main` runs the workflow and it passes on both operating systems.
  - The run's artifacts include `punaise.vsix`.
- **Out of scope:** publishing to the Marketplace or Open VSX (Phase 4), release automation, test caching.

### PUN-027 Alpha pre-release on the Marketplace

- **Status:** done · **Owner:** agent · **Tier:** standard · **Estimate:** S · **Depends on:** PUN-026
- **Description:** Publish the extension under the `ienfald` publisher as a Marketplace pre-release marked Preview, so it can be installed on other machines. A version tag such as `v0.1.0` on `main` triggers a workflow that tests, checks the tag against the manifest version and publishes with `vsce publish --pre-release`, authenticating through GitHub OIDC trusted publishing (no stored token). The Marketplace page says plainly that this is an alpha.
- **Acceptance criteria:**
  - The manifest uses publisher `ienfald`, is marked preview and links to the repository; tests use the new extension ID.
  - Pushing a matching version tag publishes a pre-release; a tag that does not match the manifest version fails before publishing.
- **Out of scope:** Open VSX (Phase 4), stable releases, changelogs, an icon.
- **Needs the human:** configure trusted publishing for this repository and workflow on the publisher page, then push the first tag.
- **Note:** 0.1.0 was published on 2026-11-20 from tag `v0.1.0` through OIDC trusted publishing.

### PUN-021 Clean build output before compiling tests

- *Not ready.* The extension's `tsc` output folder (`packages/extension/out/`) is never cleaned, so compiled tests for deleted files (for example after switching branches) still run and can fail. Found during PUN-002.

## Phase 1: Personal MVP

Phase 1 ships as version `0.2.x` (see [versions](#versions)). The Phase 0 gate passed on 2026-11-27, and the order below reflects its [findings](validation/phase-0.md). Agents must not start them until a human marks them ready.

### PUN-011 Persist pins per workspace, with JSON export and import

- **Status:** done · **Owner:** agent · **Tier:** strong · **Estimate:** M · **Depends on:** PUN-010
- **Description:** Pins survive restarts: after each change the pin set (ids, order, path and symbol identity, never code) is saved to the workspace's `workspaceState` and restored on activation. Pins whose files changed meanwhile resolve as usual. Export uses the same JSON shape as a theme file in [design.md](design.md#example-theme) (`version: 1` and a `pins` array), checked in `packages/core`; unknown fields are ignored, and invalid input gets a specific message and changes nothing. New commands: **Punaise: Copy Pins as JSON** (clipboard, for Journey 4's quick sharing), **Punaise: Export Pins to File…**, and **Punaise: Import Pins…** (from the clipboard or a file), which adds pins after the existing ones and skips duplicates.
- **Acceptance criteria:**
  - After reloading the window the pins and their order are back, in that workspace only; another workspace keeps its own set.
  - What is stored contains no code (checked by a test).
  - Copy as JSON, then Import in another workspace, reproduces the pins; importing twice adds no duplicates.
  - Invalid JSON or an unknown `version` gives a specific message and leaves the pins unchanged.
  - The format code has unit tests in core; integration tests cover restore and the export/import round trip.
  - The version becomes 0.2.0 (first Phase 1 item).
- **Out of scope:** themes and `.punaise/` files (PUN-012, Phase 2), notes (PUN-016), remembering expanded cards, multi-root disambiguation of same-named files, sync across machines.
- **Note:** Restore is tested by saving to and restoring from a memento; a real window reload was not automated. Pins of other types in an imported file (Markdown, notes) are skipped and counted. Also fixed a race in the PUN-022 strip that made its test flaky (separate commit).

The items below were refined and approved on 2026-11-27. Items marked *Not ready* wait on a decision.

**Pin set and theme.** Until PUN-012 lands, "the pins" means the workspace's single pin set. After it, the same actions apply to the current theme.

### PUN-028 Clear all pins

- **Status:** done · **Owner:** agent · **Tier:** standard · **Estimate:** XS · **Depends on:** PUN-011
- **Description:** A **Clear all** action in the panel (next to the strip, shown only when there are pins) and a **Punaise: Clear All Pins** command remove every pin at once. There is no confirmation dialog; instead a notification says "Cleared N pins" with an **Undo** button that restores them with their ids and order. The cleared set is persisted like any other change.
- **Acceptance criteria:**
  - Clear all empties the panel, which then shows the empty state.
  - Undo brings back the same pins in the same order, and they persist.
  - Clearing an empty pin set does nothing and shows no notification.
- **Out of scope:** undo for single removals, clearing several themes at once.

### PUN-016 Pin notes

- **Status:** done · **Owner:** agent · **Tier:** standard · **Estimate:** S · **Depends on:** PUN-011
- **Description:** Any pin can carry one short line of plain text recording the developer's reasoning (decisions D-1 and D-5). The card shows the note under its header, muted, in collapsed and expanded state. An **Add note** link appears on hover or focus; clicking it, or the note itself, turns it into a single-line text field: Enter saves, Escape cancels, saving an empty note removes it. Notes are trimmed, single-line and limited to 200 characters. They are stored in the optional `note` field of the pin format in [design.md](design.md#format-rules), so persistence, export and import carry them.
- **Acceptance criteria:**
  - A note can be added, edited and removed from the card without the mouse, and editing never toggles the card.
  - Notes survive a restart and round-trip through Copy Pins as JSON and Import.
  - A note with line breaks or over 200 characters is stored as one trimmed line of at most 200 characters.
  - Nothing ever requires a note.
- **Out of scope:** standalone note pins, Markdown in notes, lead status (PUN-018).
- **Note:** Also touched `pinTransfer.ts`, because import re-adds pins and has to carry their notes (6 files, at the 1.5× limit). Webview keyboard editing (Enter, Escape, no card toggle) was checked by reading the code, not by an automated test. A pin added after Clear all and given a note loses that note if Undo is used, because Undo re-adds such pins by identity only.

### PUN-029 Copy pins as context

- **Status:** todo · **Owner:** agent · **Tier:** strong · **Estimate:** S · **Depends on:** PUN-016
- **Description:** **Punaise: Copy Pins as Context** puts Markdown on the clipboard for pasting into a coding agent, an early, theme-less slice of Phase 2's Copy Theme as Context (Journey 7). A quick pick offers **Signatures** or **Full code**, each with a size estimate (characters and approximate tokens). Each pin becomes a heading with its container chain, kind and path, its note as a quote, and its code in a fenced block tagged with the file's language. Pins that do not resolve are listed as "not found at <path>" so the agent sees that they are stale. Code is read live, as in the cards; nothing is stored. The format is written down in `docs/agent-context.md`, because Phase 2 builds on it.
- **Acceptance criteria:**
  - Both choices produce the documented format, in pin order, with notes and not-found pins included.
  - The size estimates shown match the copied text.
  - The format is documented and covered by a test on the TypeScript fixture.
- **Out of scope:** the MCP server and CLI (Phase 2), documentation views, theme metadata.

### PUN-012 Personal themes

- **Status:** done · **Owner:** agent · **Tier:** strong · **Estimate:** M · **Depends on:** PUN-011, PUN-028
- **Description:** Pins belong to named personal themes, stored per workspace. A theme has a name, an optional description (for an investigation, the question being asked, as in Journey 3) and its ordered pins, in the theme shape of [design.md](design.md#example-theme). A **Scratch** theme always exists and is where pins go when no other theme is chosen, so no setup is needed (Journey 1). The panel header shows the current theme's name; clicking it opens a quick pick to switch, create, rename or delete themes, and the same actions exist as commands. Each theme remembers which cards were expanded. The pin set saved by PUN-011 becomes the Scratch theme on first start. Export, import, clear and copy act on the current theme; export includes the theme's name and description.
- **Acceptance criteria:**
  - Themes can be created, renamed, deleted and switched from the panel and from commands; deleting a theme offers undo.
  - Scratch cannot be deleted, and pinning works with no setup.
  - Themes, their pins and their expanded cards survive a restart.
  - Pins saved by 0.2.0 appear in Scratch after upgrading.
  - An exported theme imports as a new theme with the same name, or into the current theme, as the user chooses.
- **Out of scope:** repository themes in `.punaise/` (Phase 2), follow-cursor (PUN-014), moving pins between themes (later), scroll-position restore per theme.
- **Note:** New commands: Switch Theme…, New Theme…, Rename Theme… (name and description; Scratch can be renamed) and Delete Theme, which acts on the current theme. Themes are saved under a new `punaise.themes` key; the old `punaise.pins` key is only read, once, to fill Scratch. Import without a name in the file uses "Imported". Clear all's Undo now does nothing if the theme was switched in between, so pins never land in the wrong theme. The panel header was checked by a rendering test, not by clicking in a real window. About 440 changed lines, just over the M budget.

### PUN-013 Reorder pins

- **Status:** done · **Owner:** agent · **Tier:** standard · **Estimate:** S · **Depends on:** PUN-011
- **Description:** Cards can be dragged to a new position; a drop indicator shows where the card will land. For keyboard users, `Alt+Up` and `Alt+Down` on a focused card header move it by one place. The new order is the canonical pin order, persisted and exported. Dragging never toggles, opens or removes a card.
- **Acceptance criteria:**
  - Dragging a card to any position, including first and last, gives that order, which survives a restart.
  - The keyboard moves work and keep focus on the moved card.
  - Pin ids do not change when reordering.
- **Out of scope:** dragging pins between themes or into the editor.
- **Note:** The webview moves the card itself and tells the host its new index, so nothing is re-rendered and focus and open cards stay as they were. The drag handle is the card header (for a found symbol that includes the signature, which can therefore no longer be selected as text). Unresolved cards' headers became focusable so they can be moved by keyboard too. Drag and the keyboard moves were checked by reading the code; the store, persistence and markup are tested.

### PUN-014 Follow-cursor and fixed modes

- **Status:** todo · **Owner:** agent · **Tier:** strong · **Estimate:** M · **Depends on:** PUN-012
- **Description:** The panel gets a mode, shown and switched in its header. **Fixed** (the default) always shows the chosen theme. **Follow** switches, about 200 ms after the cursor stops, to the personal theme that contains the symbol under the cursor, or failing that the file, and says why ("contains this function", "contains a pin in this file"). When several themes match, the one used most recently wins. When nothing matches, the panel keeps showing the theme it showed last (the fallback), with a muted "no theme for this code" line so the user knows following is working. Switching never happens while the pointer is over the panel or a card is being edited, and expanded cards stay as they were per theme. Matching is exact (name and container chain, then path); broader relevance is Phase 3.
- **Acceptance criteria:**
  - In Follow mode, moving into a symbol pinned in another theme switches to that theme within about a quarter second of the cursor stopping, with the reason shown.
  - With no match the panel stays put and shows the no-match line.
  - Fixed mode never switches. The mode survives a restart.
  - Matching costs no more than one symbol lookup per cursor stop, whatever the number of themes.
- **Out of scope:** manual and freeze modes (PUN-030), repository themes, relevance ranking.

### PUN-030 Manual and freeze modes

- **Status:** todo · **Owner:** agent · **Tier:** standard · **Estimate:** S · **Depends on:** PUN-014
- **Description:** Two more modes, completing the roadmap's set. **Manual** never switches by itself; when another theme matches the cursor, the header offers it as a one-click "Switch to <theme>" chip with the reason. **Freeze** pauses Follow temporarily (for reading) and returns to Follow when unfrozen; a **Punaise: Toggle Freeze** command with a default keybinding (not a Ctrl+Alt combination) toggles it, and the header shows that the panel is frozen.
- **Acceptance criteria:**
  - Manual mode offers matching themes and switches only when the chip is clicked.
  - Freeze stops all automatic switching until unfrozen, then Follow resumes.
- **Out of scope:** per-theme modes.

### PUN-015 Recent trail

- **Status:** todo · **Owner:** agent · **Tier:** standard · **Estimate:** M · **Depends on:** PUN-022
- **Description:** Punaise remembers the last 20 distinct symbols the cursor rested in for at least two seconds (Journey 3: "pin it from the trail of recently visited symbols"), using the strip's symbol lookup. **Punaise: Pin from Recent Symbols…** and a **Recent** link in the strip open a quick pick, newest first, showing name, container chain and path, with already pinned symbols marked; choosing one pins it. The trail is kept per workspace and survives restarts, so yesterday's trail is there in the morning. It stores identity only, like pins.
- **Acceptance criteria:**
  - Symbols visited for two seconds or more appear in the trail, newest first, without duplicates; brief passes do not.
  - Pinning from the trail works for symbols in files that are not open.
  - The trail holds at most 20 entries and survives a restart.
- **Out of scope:** showing the trail as a panel section, navigation history across files that have no symbols.

### PUN-023 Pin symbols near the cursor

- *Not ready: needs the human to choose what "near" means.*
- **Status:** todo · **Owner:** agent · **Tier:** standard · **Estimate:** S · **Depends on:** PUN-022
- **Description:** Offer symbols textually close to the cursor as one-click pins, after the candidate strip's chips. Close means position in the file, not the call graph (D-4, Phase 3). **Proposed:** the previous and next sibling of the innermost symbol under the cursor, shown as dimmed chips after a separator, so the strip stays one line.
- **To decide:** siblings, symbols visible in the editor, or within N lines; how many to show.
- **Acceptance criteria (for the proposal):**
  - With the cursor in a method, its neighbouring methods appear as dimmed chips and pin on click.
  - At the start or end of a container only the existing neighbour appears.
- **Out of scope:** call-graph neighbours.

### PUN-017 Local usage stats

- **Status:** todo · **Owner:** agent · **Tier:** standard · **Estimate:** S · **Depends on:** PUN-014
- **Description:** Punaise counts, locally and per day, what the [roadmap's metrics](roadmap.md#success-metrics) need: pins created (by shortcut, strip, trail or import), cards expanded, pin-to-source navigations, copies as context, and in Follow mode the follow-cursor hit rate (cursor stops that found a matching theme, out of all cursor stops). Counts are kept in `globalState` for the last 90 days and never leave the machine. **Punaise: Show Usage Stats** opens them as a read-only Markdown document the user can read or choose to share; **Punaise: Reset Usage Stats** clears them.
- **Acceptance criteria:**
  - Each counted action increments its count, and the hit rate is right for a scripted sequence of cursor stops.
  - The stats document lists counts per week and totals, with no file paths or symbol names.
  - No network request is made (checked by reviewing the code for network APIs).
- **Out of scope:** sending stats anywhere, charts.

### PUN-018 Lead status on pins

- *Not ready: blocked on the lead-status half of D-1.*
- **Status:** todo · **Owner:** agent · **Tier:** standard · **Estimate:** S · **Depends on:** PUN-016, D-1
- **Description:** If D-1 adopts it: an optional `status` on pins, one of open, ruled out or confirmed (Journey 3), shown as a subtle badge on the card and set from a small control next to the note. A filter in the header hides ruled-out pins. Stored, exported and copied as context with the pin.
- **Acceptance criteria:** a status can be set and cleared from the card and the keyboard; it survives restart and export; the filter hides ruled-out pins and shows how many are hidden.
- **Out of scope:** statuses beyond the three.

### PUN-019 Documentation view

- **Status:** done · **Owner:** agent · **Tier:** standard · **Estimate:** S · **Depends on:** PUN-006
- **Description:** A card can show the symbol's documentation, the vision's third view: its docstring or leading doc comment (JSDoc, Python docstring) taken from the source, rendered as Markdown under the signature in a muted style. Cards without documentation show nothing extra. Rendering stays in the extension host; the webview gets sanitised HTML with no scripts, images or links that load anything.
- **Acceptance criteria:**
  - A TypeScript function with JSDoc and a Python function with a docstring show their documentation; one without shows none.
  - Documentation updates live with the code (PUN-008).
  - Markdown in documentation cannot inject script or load remote content.
- **Out of scope:** hover-provider documentation, linked Markdown files, selection pins (PUN-031).
- **Note:** No Markdown library: a small escape-first renderer (paragraphs, lists, fenced code, headings, inline code, bold, italics; links and images become their text). Python docstring extraction is covered by core unit tests only, since the test host has no Python language server. Five files instead of four (one is a one-line export).

### PUN-031 Selection pins

- **Status:** done · **Owner:** agent · **Tier:** strong · **Estimate:** M · **Depends on:** PUN-011, D-7
- **Description:** Pin a range of lines, not only a whole symbol. A new command **Punaise: Pin Selection** (`punaise.pinSelection`, in the editor context menu when there is a selection, no default keybinding) pins the selected lines, extended to whole lines, as a new pin type `selection` ([design.md](design.md#selection-pins)). The pin stores an anchor (the innermost enclosing symbol's identity and line offsets from that symbol's first line, or the file when there is no enclosing symbol) and three hashes: the selection, the 2 non-blank lines before it and the 2 after, each with all whitespace removed. It shows as a card like a symbol pin (titled with the enclosing symbol and the line range), kept live (PUN-008), and resolves as follows: the selection hash at the stored offset means **resolved**; otherwise an exact match elsewhere is followed and the stored offset updated (still **resolved**), picking between several matches by: inside the enclosing symbol first, then most matching context hashes, then nearest to the stored offset. No match at all shows the card as **missing**, like a symbol pin. This item reuses PUN-011's persistence, export and import for the new type.
- **Acceptance criteria:**
  - Pin Selection on lines inside a method creates a selection pin; on top-level lines it anchors to the file. A selection that is already pinned is not pinned twice.
  - Editing code above the enclosing symbol, or inside the symbol above the selection, keeps the card showing the same lines.
  - Reformatting the selected lines (whitespace only) keeps the pin resolved.
  - Two identical copies of the selected lines in the symbol: the pin keeps showing the copy whose context matches, and with identical context the copy nearest the stored offset (core unit tests).
  - Changing or deleting the selected lines shows the card as missing (until PUN-033 adds the changed state).
  - What is stored and exported contains hashes and offsets, never code (checked by a test); export and import round-trip selection pins, and files from before this item still load.
  - The matching logic lives in `packages/core` and has unit tests.
- **Out of scope:** the changed and ambiguous states and their actions (PUN-033); character-level selections within a line; selections across files; following a selection to another file; documentation view and signature view for selection cards.
- **Note:** 12 source files instead of 8 (at the 1.5× limit): widening `SymbolPin` to a `Pin` union touched five files with one- or two-line type changes. Without a language server the selection anchors to the file. Selection cards are always open, with no collapsed signature view.

### PUN-033 Moved, changed and ambiguous selection pins

- **Status:** done · **Owner:** agent · **Tier:** strong · **Estimate:** M (re-sized from S when the moved glyph was folded in) · **Depends on:** PUN-031
- **Description:** Never change a selection pin silently. **Moved:** when PUN-031 follows the lines and the pin's anchor changes (a new offset inside its symbol, another symbol, or a copy elsewhere), the header shows a small muted `⤳` button whose tooltip says what changed, for example "Moved 2 lines down in Service › run" or "Now in Service › retry; was in Service › run", adding that the surrounding code differs when no context hash matches. The pin keeps where it was last confirmed in an optional `confirmed` field, so the glyph survives restarts; clicking it, or re-pinning, confirms the new place. A whole symbol moving with the lines inside it changes no anchor and shows no glyph. Two states that PUN-031 shows as missing. **Changed:** the enclosing symbol is found but the selection hash matches nowhere; the card shows the lines now at the stored offset (same line count) with a "changed" badge and the actions **Re-pin as shown** (recompute the hashes for those lines) and **Unpin**. **Ambiguous:** the enclosing symbol is gone and several matches in the file tie on context (the stored offset means nothing without its symbol, so nearness does not count); the card lists the candidates by line number, clicking one re-pins there. Detection stays read-only: nothing is re-pinned without the user choosing it.
- **Acceptance criteria:**
  - Editing code inside the symbol above a pinned selection shows the glyph with a hint naming the move; clicking it removes the glyph, which stays away after a restart. Editing above the symbol shows no glyph.
  - Editing a pinned selection shows it as changed with the current lines; Re-pin as shown makes it resolved again; Unpin removes it.
  - Deleting the enclosing symbol with two equal copies of the lines left in the file shows the ambiguous state; picking a candidate resolves the pin to it.
  - The glyph and both states can be reached and acted on with the keyboard.
- **Out of scope:** suggesting candidates by similarity rather than exact hash; Git history.
- **Note:** A changed pin shows the lines at its stored offset, kept inside its symbol. Keyboard access comes from the glyph and actions being ordinary buttons; the webview itself has no automated keyboard test.

### PUN-020 Recruit external testers

- **Status:** todo · **Owner:** human · **Tier:** — · **Estimate:** — · **Depends on:** —
- **Description:** Find two or three developers outside the project who will use Punaise on their own repositories during Phase 1. Recruiting takes longer than building, so start now.
- **Acceptance criteria:** at least two testers have installed the pre-release and agreed to share feedback (and, if they choose, their usage stats from PUN-017) after two weeks.

### PUN-024 Pins in the editor

- **Status:** todo · **Owner:** agent · **Tier:** standard · **Estimate:** S · **Depends on:** PUN-008
- **Description:** A small pin icon in the editor gutter on the first line of every pinned symbol in the visible files, like a breakpoint dot, kept up to date as code moves. A **Pin Symbol** entry in the line-number context menu pins the innermost symbol on that line, close to the breakpoint gesture. Extensions cannot handle clicks in the gutter itself, so the icon is display-only.
- **Acceptance criteria:**
  - Pinned symbols show the icon in open editors; it follows edits and disappears when the pin is removed.
  - Right-clicking a line number inside a function offers Pin Symbol, which pins it.
  - A setting turns the gutter icon off.
- **Out of scope:** CodeLens, hover actions, icons in the minimap or scrollbar.

### PUN-025 Usage tips

- **Status:** todo · **Owner:** agent · **Tier:** standard · **Estimate:** XS · **Depends on:** PUN-009
- **Description:** One short tip at the bottom of the panel, building on PUN-009's dismissible hint: for example pinning from the strip, the open link, notes, Copy Pins as Context and follow-cursor. A tip changes only when the panel is opened, never while it is visible. Each tip can be dismissed, and **Don't show tips** hides them all; both are remembered in `globalState`. Tips only mention features that exist in the installed version.
- **Acceptance criteria:**
  - At most one tip is visible, and it does not change while the panel is open.
  - Dismissed tips do not come back; Don't show tips hides all of them after a restart.
- **Out of scope:** tips anywhere outside the panel, onboarding walkthroughs.

### PUN-032 Fix the flaky rename-and-undo live pins test

- **Status:** done · **Owner:** agent · **Tier:** standard · **Estimate:** XS · **Depends on:** —
- **Description:** "renaming shows the pin as not found; undo resolves it again" in `livePins.test.ts` failed once in four runs: it runs the global `undo` command and re-renders without waiting for the edit to apply, so the second render can find nothing changed. Wait for the document change (or undo with an explicit edit) before rendering.
- **Note:** Renumbered from a duplicate PUN-031. The test now waits for the undo to reach the document before rendering again.

### PUN-034 Alt+P pins a selection when there is one

- **Status:** done · **Owner:** agent · **Tier:** standard · **Estimate:** XS · **Depends on:** PUN-031
- **Description:** Found while trying 0.2.0: with lines selected, Alt+P pinned the enclosing function, but the user expected the lines. **Pin Current Symbol** now pins the selection instead (as **Pin Selection** does) when the selection covers at least one whole line or spans several lines. A selection inside a single line, such as a double-clicked name, still pins the symbol.
- **Acceptance criteria:**
  - Alt+P with whole lines selected creates a selection pin; with a word selected or no selection, it pins the symbol as before.
  - The empty-state hint and the README describe the new behaviour.
- **Out of scope:** a separate keybinding for Pin Selection; converting between pin types (PUN-035).

### PUN-035 Turn a selection pin into a symbol pin

- *Not ready: idea from trying 0.2.0; wait for tester feedback on whether the strip already covers it.*
- **Status:** todo · **Owner:** agent · **Tier:** standard · **Estimate:** XS · **Depends on:** PUN-034
- **Description:** A small action on a selection card that pins its enclosing symbol in its place. Today the strip pins the symbol and `×` removes the selection pin, which may be enough.
