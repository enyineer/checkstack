import React, {
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useRef,
  useState,
} from "react";
import { CHANGES_SAVED } from "@checkstack/common";
import { createRegisteredContext } from "@checkstack/frontend-api";
import { SettingsSaveBar, useToast } from "@checkstack/ui";

/** One section of a stream's Settings tab that has something to save. */
export interface StreamSettingsPart {
  /** Unique on the page: "details", "systems", "severity". */
  id: string;
  /** Something differs from what is stored. */
  dirty: boolean;
  /** The caller may save this part. */
  canSave: boolean;
  /**
   * Save this part. Resolves `false` when it was not saved: it has a problem it
   * shows itself, or the mutation failed (its own toast says why).
   */
  save: () => Promise<boolean>;
  /** Back to what is stored. */
  reset: () => void;
}

interface PartState {
  dirty: boolean;
  canSave: boolean;
}

interface StreamSettingsContextValue {
  report: (props: { id: string; state: PartState | undefined }) => void;
  attach: (props: {
    id: string;
    actions: Pick<StreamSettingsPart, "save" | "reset">;
  }) => void;
  saveAll: () => Promise<void>;
  pending: boolean;
}

const StreamSettingsContext = createRegisteredContext<StreamSettingsContextValue | undefined>(
  "telemetry-frontend.StreamSettings",
);

/**
 * The Settings tab of a stream. Its sections are saved by different calls, but
 * a reader sees one page: the sections report their changes here with
 * {@link useStreamSettingsPart}, and one bar at the bottom saves them all.
 */
export function StreamSettingsPage({
  children,
}: {
  children: React.ReactNode;
}): React.ReactElement {
  const toast = useToast();
  const [parts, setParts] = useState<ReadonlyMap<string, PartState>>(() => new Map());
  const [pending, setPending] = useState(false);
  const running = useRef(false);
  const actions = useRef(
    new Map<string, Pick<StreamSettingsPart, "save" | "reset">>(),
  );

  const report = useCallback<StreamSettingsContextValue["report"]>(
    ({ id, state }) =>
      setParts((previous) => {
        const next = new Map(previous);
        if (state) next.set(id, state);
        else {
          next.delete(id);
          actions.current.delete(id);
        }
        return next;
      }),
    [],
  );
  const attach = useCallback<StreamSettingsContextValue["attach"]>(
    ({ id, actions: own }) => void actions.current.set(id, own),
    [],
  );

  const dirtyIds = useMemo(
    () =>
      [...parts].filter(([, part]) => part.dirty && part.canSave).map(([id]) => id),
    [parts],
  );

  const saveAll = useCallback(async () => {
    if (running.current || dirtyIds.length === 0) return;
    running.current = true;
    setPending(true);
    try {
      let saved = true;
      // One after the other: some parts write the same record.
      for (const id of dirtyIds) {
        const ok = (await actions.current.get(id)?.save()) ?? true;
        saved = saved && ok;
      }
      if (saved) toast.success(CHANGES_SAVED);
    } finally {
      running.current = false;
      setPending(false);
    }
  }, [dirtyIds, toast]);

  const context = useMemo(
    () => ({ report, attach, saveAll, pending }),
    [report, attach, saveAll, pending],
  );

  return (
    <StreamSettingsContext.Provider value={context}>
      <div className="space-y-6">
        {children}
        {[...parts.values()].some((part) => part.canSave) && (
          <SettingsSaveBar
            sticky
            className="-mx-1 bg-background px-1"
            dirty={dirtyIds.length > 0}
            pending={pending}
            onSave={() => void saveAll()}
            onDiscard={() => {
              for (const id of dirtyIds) actions.current.get(id)?.reset();
            }}
          />
        )}
      </div>
    </StreamSettingsContext.Provider>
  );
}

/**
 * Makes a section part of the page's one save bar. Returns whether a save runs
 * (turn the fields off meanwhile) and `saveAll`, for Enter in a field.
 */
export function useStreamSettingsPart({
  id,
  dirty,
  canSave,
  save,
  reset,
}: StreamSettingsPart): { pending: boolean; saveAll: () => Promise<void> } {
  const page = useContext(StreamSettingsContext);
  if (!page) {
    throw new Error("useStreamSettingsPart must be used within a StreamSettingsPage");
  }
  const { report, attach } = page;
  // The latest closures, so saving always sends what is on screen.
  useEffect(() => attach({ id, actions: { save, reset } }), [attach, id, save, reset]);
  useEffect(() => report({ id, state: { dirty, canSave } }), [report, id, dirty, canSave]);
  useEffect(() => () => report({ id, state: undefined }), [report, id]);
  return { pending: page.pending, saveAll: page.saveAll };
}
