import { useCallback, useMemo, useRef, useState } from "react";
import type {
  EditorSavePart,
  RegisterEditorPart,
} from "@checkstack/healthcheck-common";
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
