import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import type { EditorSavePart, RegisterEditorPart } from "../../slots";
import {
  dirtyParts,
  emptyEditorPartRegistry,
  saveDirtyParts,
  withPart,
  withoutPart,
  type EditorPartRegistry,
  type EditorPartSaveResult,
} from "./editor-parts.logic";

export type { EditorPartSaveResult } from "./editor-parts.logic";

/**
 * The editor page's registry of plugin-contributed parts (filled through
 * `HealthCheckEditorSectionSlot` / `AssignmentSettingsSectionSlot`). Pass
 * `registerPart` in the slot contexts; call `saveAll` after the check itself
 * was written.
 */
export function useEditorParts(): {
  /** Every registered part, in registration order. */
  parts: EditorSavePart[];
  /** The registered parts that hold unsaved changes. */
  dirty: EditorSavePart[];
  registerPart: RegisterEditorPart;
  /** Save every dirty part; one result per part, never rejects. */
  saveAll: (ctx: { configurationId: string }) => Promise<EditorPartSaveResult[]>;
} {
  const [registry, setRegistry] = useState<EditorPartRegistry>(
    emptyEditorPartRegistry,
  );
  // saveAll reads the latest registry without changing identity per render.
  const registryRef = useRef(registry);
  registryRef.current = registry;

  const registerPart = useCallback<RegisterEditorPart>((part) => {
    setRegistry((current) => withPart({ registry: current, part }));
    return () => {
      setRegistry((current) => withoutPart({ registry: current, part }));
    };
  }, []);

  const saveAll = useCallback(
    ({ configurationId }: { configurationId: string }) =>
      saveDirtyParts({
        parts: [...registryRef.current.values()],
        configurationId,
      }),
    [],
  );

  const parts = useMemo(() => [...registry.values()], [registry]);
  const dirty = useMemo(() => dirtyParts({ registry }), [registry]);

  return { parts, dirty, registerPart, saveAll };
}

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
  label: string;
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
