/** Display name of the product, shared by the extension, CLI and MCP server. */
export const PRODUCT_NAME = "Punaise";

export { SYMBOL_KINDS, isSamePin, isSameSymbol, isSymbolTarget, type Pin, type PinTarget, type SymbolIdentity, type SymbolKind, type SymbolPin, type SymbolTarget } from "./pin.js";
export type { SelectionAnchor, SelectionHashes, SelectionPin, SelectionTarget } from "./pin.js";
export { anchorSelection, findSelection, hashLines, moveHint, type LineRange, type SelectionMatch } from "./selection.js";
export { PinStore, baseId, type AddResult } from "./pinStore.js";
export { symbolAtPosition, symbolChainAtPosition, type Position, type SymbolNode } from "./symbolAtPosition.js";
export { findSymbol, findSymbolPath } from "./symbolAtPosition.js";
export { signatureLineCount } from "./signature.js";
export { parsePinFile, parsePins, serializePins, toPinFile, type ParseResult, type PinFile, type ThemeLabel } from "./pinFile.js";
export { SCRATCH_ID, ThemeSet, type DeletedTheme, type StoredTheme, type ThemeInfo, type ThemesFile } from "./themeSet.js";
export { docComment } from "./docComment.js";
