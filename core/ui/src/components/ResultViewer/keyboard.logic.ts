/**
 * Keyboard models for the result viewer: the APG tree view pattern (one tab
 * stop, roving focus) and the viewer-scoped shortcuts.
 */
import type { TreeRow } from "./tree.logic";

export type TreeKeyAction =
  | { type: "focus"; index: number }
  | { type: "expand"; path: string }
  | { type: "collapse"; path: string }
  | { type: "expandSiblings"; paths: string[] }
  | { type: "activate"; index: number }
  | { type: "activateDirect"; index: number }
  | { type: "none" };

/**
 * Resolve a key press on the focused tree row (APG tree view):
 * Up/Down move, Right expands or enters, Left collapses or goes to the
 * parent, Home/End jump, `*` expands all siblings, Enter activates
 * (opens the "add rule" popover of a value in pick mode / toggles a
 * container), Shift+Enter activates directly (adds the rule without the
 * popover), printable characters type-ahead to the next row whose key
 * starts with them.
 */
export function resolveTreeKey({
  key,
  rows,
  index,
  typeahead,
  shiftKey = false,
}: {
  key: string;
  rows: ReadonlyArray<TreeRow>;
  index: number;
  /** Shift held (Shift+Enter = direct activation). */
  shiftKey?: boolean;
  /** Accumulated type-ahead buffer (including this key when printable). */
  typeahead?: string;
}): TreeKeyAction {
  const row = rows[index];
  if (!row) return rows.length > 0 ? { type: "focus", index: 0 } : { type: "none" };
  switch (key) {
    case "ArrowDown": {
      return index < rows.length - 1 ? { type: "focus", index: index + 1 } : { type: "none" };
    }
    case "ArrowUp": {
      return index > 0 ? { type: "focus", index: index - 1 } : { type: "none" };
    }
    case "Home": {
      return { type: "focus", index: 0 };
    }
    case "End": {
      return { type: "focus", index: rows.length - 1 };
    }
    case "ArrowRight": {
      if (row.expandable && !row.expanded) return { type: "expand", path: row.path };
      if (row.expandable && row.expanded && rows[index + 1]?.parentPath === row.path) {
        return { type: "focus", index: index + 1 };
      }
      return { type: "none" };
    }
    case "ArrowLeft": {
      if (row.expandable && row.expanded) return { type: "collapse", path: row.path };
      if (row.parentPath !== undefined) {
        const parentIndex = rows.findIndex((candidate) => candidate.path === row.parentPath);
        if (parentIndex !== -1) return { type: "focus", index: parentIndex };
      }
      return { type: "none" };
    }
    case "*": {
      const paths = rows
        .filter((candidate) => candidate.parentPath === row.parentPath && candidate.expandable)
        .map((candidate) => candidate.path);
      return { type: "expandSiblings", paths };
    }
    case "Enter": {
      return shiftKey ? { type: "activateDirect", index } : { type: "activate", index };
    }
    default: {
      break;
    }
  }
  if (typeahead && typeahead.length > 0) {
    const needle = typeahead.toLowerCase();
    for (let offset = 1; offset <= rows.length; offset++) {
      const candidateIndex = (index + offset) % rows.length;
      const candidate = rows[candidateIndex]!;
      if (String(candidate.key ?? "").toLowerCase().startsWith(needle)) {
        return { type: "focus", index: candidateIndex };
      }
    }
  }
  return { type: "none" };
}

/** Whether a key is a printable type-ahead character. */
export function isTypeaheadKey(key: string): boolean {
  return key.length === 1 && key !== "*" && key !== " " && /\S/.test(key);
}

export type ViewerShortcut =
  | { type: "focusFilter" }
  | { type: "expandAll" }
  | { type: "collapseAll" }
  | { type: "copyPath" }
  | { type: "copyValue" }
  | { type: "nextFailing" }
  | { type: "previousFailing" }
  | { type: "selectSection"; index: number }
  | { type: "runAgain" }
  | { type: "help" };

/** The Tabs item id of a section. */
export function sectionItemId({ viewerId, sectionId }: { viewerId: string; sectionId: string }): string {
  return `${viewerId}-${sectionId}`;
}

/**
 * DOM id of a section's tab (Tabs renders `tab-<item id>`). A section switch
 * by key focuses it, so focus never falls to <body> with the hidden section.
 */
export function sectionTabDomId({ viewerId, sectionId }: { viewerId: string; sectionId: string }): string {
  return `tab-${sectionItemId({ viewerId, sectionId })}`;
}

/** The shortcut list shown in the `?` popover. */
export const VIEWER_SHORTCUTS: ReadonlyArray<{ keys: string; label: string }> = [
  { keys: "/", label: "Filter by JSONPath or text" },
  { keys: "e / Shift+E", label: "Expand / collapse all" },
  { keys: "c / Shift+C", label: "Copy path / copy value" },
  { keys: "n / Shift+N", label: "Next / previous failing value" },
  { keys: "1-6", label: "Switch section" },
  { keys: "r", label: "Run again" },
  { keys: "?", label: "Show shortcuts" },
];

/**
 * Map a key press inside the viewer to a shortcut. Ignored while typing in a
 * field, or with Ctrl / Meta / Alt held.
 */
export function resolveViewerShortcut({
  key,
  shiftKey,
  ctrlKey,
  metaKey,
  altKey,
  inTextField,
}: {
  key: string;
  shiftKey: boolean;
  ctrlKey: boolean;
  metaKey: boolean;
  altKey: boolean;
  inTextField: boolean;
}): ViewerShortcut | undefined {
  if (inTextField || ctrlKey || metaKey || altKey) return undefined;
  switch (key) {
    case "/": {
      return { type: "focusFilter" };
    }
    case "?": {
      return { type: "help" };
    }
    case "e": {
      return { type: "expandAll" };
    }
    case "E": {
      return { type: "collapseAll" };
    }
    case "c": {
      return { type: "copyPath" };
    }
    case "C": {
      return { type: "copyValue" };
    }
    case "n": {
      return { type: "nextFailing" };
    }
    case "N": {
      return { type: "previousFailing" };
    }
    case "r": {
      return shiftKey ? undefined : { type: "runAgain" };
    }
    default: {
      break;
    }
  }
  if (/^[1-6]$/.test(key)) return { type: "selectSection", index: Number(key) - 1 };
  return undefined;
}
