import { useCallback, useEffect, useRef, useState } from "react";
import { useNavigate } from "react-router";
import { rowTarget, type AttentionRow } from "../logic/attention-rows.logic";
import {
  isTypingTarget,
  moveActiveRow,
  reconcileActiveRow,
  shortcutForKey,
} from "../logic/keyboard.logic";

/** Frames to wait for an action button to mount (gated, so possibly async). */
const MAX_ACTION_FRAMES = 30;

const rowSelector = (rowId: string) => `[data-row-id="${CSS.escape(rowId)}"]`;

/** True while a modal dialog or popover dialog is open. */
const isDialogOpen = (): boolean =>
  document.querySelector('[role="dialog"], [role="alertdialog"]') !== null;

/** A row, or nothing focused: the only places Enter means "open the row". */
const isRowContext = (target: EventTarget | null): boolean =>
  target === document.body ||
  (target instanceof HTMLElement && target.dataset.rowId !== undefined);

/**
 * Keyboard shortcuts of Home's "Needs attention" table (see
 * `keyboard.logic.ts`): j / k move a roving focus over the rows, Enter opens
 * the row's primary target, x expands, a acknowledges, s hides it for a while, ? opens the
 * help. Shortcuts are inactive while typing, while a dialog is open and with
 * any modifier held (those belong to the command palette).
 *
 * `a` and `s` expand the row and press the real Acknowledge / Remind me later control
 * in its details, so they obey exactly the same access gates as the buttons.
 */
export function useHomeKeyboard({
  rows,
  grantedRules,
  expand,
  toggle,
  onHelp,
}: {
  /** The rows in display order. */
  rows: readonly AttentionRow[];
  grantedRules: readonly string[];
  expand: (rowId: string) => void;
  toggle: (rowId: string) => void;
  onHelp: () => void;
}): { activeId: string | null; setActiveId: (rowId: string) => void } {
  const navigate = useNavigate();
  const [rawActiveId, setActiveId] = useState<string | null>(null);
  const [pending, setPending] = useState<{
    rowId: string;
    action: "acknowledge" | "snooze";
  } | null>(null);

  const ids = rows.map((row) => row.id);
  const idsKey = ids.join("\u0000");
  const activeId = reconcileActiveRow({ ids, activeId: rawActiveId });

  // Latest values for the (stable) listener.
  const latest = useRef({ rows, grantedRules, activeId, expand, toggle, onHelp, navigate });
  latest.current = { rows, grantedRules, activeId, expand, toggle, onHelp, navigate };

  const focusRow = useCallback((rowId: string) => {
    document.querySelector<HTMLElement>(rowSelector(rowId))?.focus();
  }, []);

  useEffect(() => {
    const onKeyDown = (event: KeyboardEvent) => {
      const shortcut = shortcutForKey({
        key: event.key,
        ctrlKey: event.ctrlKey,
        metaKey: event.metaKey,
        altKey: event.altKey,
        environment: {
          typing:
            event.target instanceof HTMLElement &&
            isTypingTarget({
              tagName: event.target.tagName,
              isContentEditable: event.target.isContentEditable,
            }),
          dialogOpen: isDialogOpen(),
        },
      });
      if (shortcut === null) return;
      const state = latest.current;
      const rowIds = state.rows.map((row) => row.id);
      if (shortcut === "help") {
        event.preventDefault();
        state.onHelp();
        return;
      }
      if (rowIds.length === 0) return;
      // Arrow keys and Enter keep their native meaning on a control of their own.
      if (
        (event.key === "Enter" || event.key.startsWith("Arrow")) &&
        !isRowContext(event.target)
      ) {
        return;
      }
      if (shortcut === "next" || shortcut === "previous") {
        event.preventDefault();
        const next = moveActiveRow({
          ids: rowIds,
          activeId: state.activeId,
          direction: shortcut,
        });
        if (next !== null) {
          setActiveId(next);
          focusRow(next);
        }
        return;
      }
      const current = state.activeId;
      if (current === null) return;
      const row = state.rows.find((candidate) => candidate.id === current);
      if (!row) return;
      event.preventDefault();
      if (shortcut === "open") {
        const target = rowTarget({ row, grantedRules: state.grantedRules });
        if (target) void state.navigate(target.href);
      } else if (shortcut === "expand") {
        state.toggle(current);
      } else {
        state.expand(current);
        // An incident that covers several systems has one control per system:
        // open it and let the person choose, never act on the first one.
        if (row.kind === "system" || row.systems.length === 1) {
          setPending({ rowId: current, action: shortcut });
        }
      }
    };
    document.addEventListener("keydown", onKeyDown);
    return () => document.removeEventListener("keydown", onKeyDown);
  }, [focusRow]);

  // Press the row's real Acknowledge / Remind me later control once its details mount.
  useEffect(() => {
    if (pending === null) return;
    let frames = 0;
    let handle = 0;
    const attempt = () => {
      const details = document.querySelector(
        `[data-details-for="${CSS.escape(pending.rowId)}"]`,
      );
      const button = details?.querySelector<HTMLElement>(
        `[data-triage-action="${pending.action}"]`,
      );
      if (button) {
        button.click();
        setPending(null);
        return;
      }
      frames += 1;
      if (frames >= MAX_ACTION_FRAMES) {
        // The control is not there: the caller may not do this, or it is done.
        setPending(null);
        return;
      }
      handle = requestAnimationFrame(attempt);
    };
    handle = requestAnimationFrame(attempt);
    return () => cancelAnimationFrame(handle);
  }, [pending]);

  // A row that vanished takes its stale active id with it.
  useEffect(() => {
    if (rawActiveId !== null && activeId === null) setActiveId(null);
  }, [rawActiveId, activeId, idsKey]);

  return { activeId, setActiveId };
}
