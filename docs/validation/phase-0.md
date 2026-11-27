# Phase 0 validation

PUN-010 · completed 2026-11-27 · versions 0.1.0 and 0.1.1

**Decision: GO for Phase 1.**

The pinboard was used during normal development work, without themes or AI, which is the Phase 0 gate in the [roadmap](../roadmap.md#phase-0-validation-prototype). The findings below are the developer's own answers. The number of sessions and the size of the repositories were not recorded.

## Answers

1. **Do pinned symbols stay useful after the initial investigation?** Yes, they are "quite useful already". This could only be tested within a session: pins are kept in memory, so they are lost when VS Code closes.
2. **Is the side bar better than split editors and open tabs?** Yes.
3. **Which view is used most: signature or code?** Signature.
4. **What friction came up, and what was missing?**
   - **Persistence** is the biggest gap.
   - **Cleaning up** a temporary set of pins quickly.
   - **Short comments** on pins, to record the reasoning behind them.
5. **Would pasting this set of pins into an agent have helped?** A little.

## Consequences for Phase 1

- Persistence (PUN-011) stays first.
- New: **Clear all pins** (PUN-028), straight after persistence.
- **Pin notes** (PUN-016) move up to third. Decision D-1 is settled for notes: they are optional plain text. Lead status stays open.
- Decision D-5 is adopted as a product principle: a note is one short line attached to a pin, and nothing requires one.
- New: **Copy pins as context** (PUN-029), an early, theme-less slice of Phase 2's Copy Theme as Context.
- Signature being the most used view supports keeping cards collapsed to their signature by default.
