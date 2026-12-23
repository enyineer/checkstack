import { pluginMetadata } from "./plugin-metadata";
import { useEffect, useRef } from "react";
import { createSlot } from "@checkstack/frontend-api";
import type { Text } from "@checkstack/common";

/**
 * Contract of the health check editor's plugin-contributed sections. Owned by
 * the health check COMMON package (not the frontend) so that peer domain
 * plugins (anomaly, ...) can fill the slots without depending on
 * `@checkstack/healthcheck-frontend` (see `.claude/rules/dependencies.md`).
 */

/**
 * DOM id of an editor section anchor (`hc-section-<id>`): deep links and e2e
 * use it. `more` is where plugin-contributed check-level sections live.
 */
export function healthCheckEditorSectionAnchor({
  section,
}: {
  section: string;
}): string {
  return `hc-section-${section}`;
}

/**
 * A part of the health check editor that a plugin contributes. The editor page
 * has ONE Save: it writes the check first, then calls `save` of every
 * registered part. A part registers itself only while it holds unsaved
 * changes (`dirty`), so a clean section costs the Save nothing.
 */
export interface EditorSavePart {
  /** Stable id, e.g. `"anomaly.defaults"` (one registration per id). */
  id: string;
  /** Shown in the save result list, e.g. "Anomaly defaults". */
  label: Text;
  /** Whether the part holds unsaved changes. */
  dirty: boolean;
  /**
   * The system whose settings sheet the part belongs to. Set by the editor
   * for `AssignmentSettingsSectionSlot` fillers (they need not set it), so
   * that system's row shows "Unsaved" until the page's Save.
   */
  systemId?: string;
  /**
   * Persist the part. Throw to report a failure: the page keeps the part
   * staged and offers Retry. In create mode `configurationId` is the id of
   * the check that was just created.
   */
  save: (ctx: { configurationId: string }) => Promise<void>;
}

/** Registers a part with the editor page; returns the unregister function. */
export type RegisterEditorPart = (part: EditorSavePart) => () => void;

/** Context of {@link HealthCheckEditorSectionSlot}. */
export interface HealthCheckEditorSectionContext {
  /** The check being edited; `undefined` while creating a new check. */
  configurationId?: string;
  strategyId: string;
  /** The caller cannot change the check (no access or a GitOps lock). */
  readOnly: boolean;
  registerPart: RegisterEditorPart;
}

/**
 * A titled section a plugin adds to the check editor's "More" area (check
 * level, e.g. "Anomaly defaults"). The filler renders its own title and
 * content and saves through `registerPart` - never with its own Save button.
 */
export const HealthCheckEditorSectionSlot =
  createSlot<HealthCheckEditorSectionContext>({ plugin: pluginMetadata, id: "editor.section" });

/** Context of {@link AssignmentSettingsSectionSlot}. */
export interface AssignmentSettingsSectionContext {
  configurationId: string;
  systemId: string;
  /** The caller cannot change this system's assignment. */
  readOnly: boolean;
  registerPart: RegisterEditorPart;
}

/**
 * A titled section a plugin adds to the per-system settings sheet of the
 * check editor (e.g. "Anomaly exceptions"). Rendered only for a saved check.
 * Saves through `registerPart`, together with the page's one Save.
 *
 * Host contract: a filler holds its staged state in React state, so the editor
 * keeps it MOUNTED (hidden when the sheet is closed) for as long as the page
 * has unsaved changes; unmounting it unregisters and drops its part. The same
 * holds for {@link HealthCheckEditorSectionSlot} in a collapsed area.
 */
export const AssignmentSettingsSectionSlot =
  createSlot<AssignmentSettingsSectionContext>({ plugin: pluginMetadata, id: "editor.assignment-section" });


/**
 * For a section filler: register `{ id, label, save }` with the editor while
 * `dirty` is true, and unregister when it is clean or unmounts. `save` is read
 * through a ref, so a new closure per render does not re-register the part.
 */
export function useEditorPartRegistration({
  registerPart,
  id,
  label,
  dirty,
  save,
}: {
  registerPart: RegisterEditorPart;
  id: string;
  label: Text;
  dirty: boolean;
  save: EditorSavePart["save"];
}): void {
  const saveRef = useRef(save);
  saveRef.current = save;

  useEffect(() => {
    if (!dirty) return;
    return registerPart({
      id,
      label,
      dirty: true,
      save: (ctx) => saveRef.current(ctx),
    });
  }, [registerPart, id, label, dirty]);
}
