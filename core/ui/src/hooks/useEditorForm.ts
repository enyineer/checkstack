import { useCallback, useState } from "react";
import { staticRead, type GatedRead } from "@checkstack/frontend-api";
import { useInitOnceForKey } from "./useInitOnceForKey";

/**
 * Options the editor hands to its loader query. `gcTime: 0` drops the cached
 * result as soon as the editor unmounts, so reopening the same record never
 * seeds the form from a stale entry (see "One-shot editors" in the query
 * invalidation guide). `keepOnError` keeps the editor on the page when a later
 * background refresh fails. Spread it into the query's options.
 */
export interface EditorLoaderOptions {
  gcTime: 0;
  keepOnError: true;
}

/**
 * What an editor's loader returns: the gate-fused read of the record
 * (`client.getThing.useGatedQuery(input, options)`). Only READY data (never
 * placeholder data) seeds the form; a FAILED read and a DENIED one are errors,
 * so an editor never opens on its defaults as if nothing were stored (saving
 * those would overwrite the real values).
 */
export type EditorLoaderResult<TData> = GatedRead<TData>;

/** What `key` may read besides the record. */
export interface EditorKeyMeta {
  /** When the loader last received data (0 when it has none). */
  dataUpdatedAt: number;
}

type EditorKey = string | number | null | undefined;

export interface UseEditorFormOptions<TData, TForm> {
  /**
   * Loads the record the editor edits. It is called with
   * {@link EditorLoaderOptions}; pass them to the query:
   *
   * ```ts
   * const client = usePluginClient(StationApi);
   * const editor = useEditorForm({
   *   useLoader: (options) => client.getStation.useGatedQuery({ id }, { ...options, enabled: id !== "new" }),
   *   toForm: (station) => ({ name: station.name }),
   *   initial: { name: "" },
   * });
   * ```
   *
   * Omit it when the record is already in hand (`data`, e.g. a prop) or the
   * editor only ever creates.
   */
  /** A ready read with no record (`null` / `undefined`) leaves the form unseeded. */
  useLoader?: (
    options: EditorLoaderOptions,
  ) => EditorLoaderResult<TData | null | undefined>;
  /** The record, when it is already loaded by the caller (a prop). */
  data?: TData | null;
  /**
   * Identifies the record: the form is seeded once per key, so a background
   * refetch of the same record never wipes in-progress edits, while opening
   * another record re-seeds. Default: one constant key (a singleton config).
   */
  key?: (data: TData, meta: EditorKeyMeta) => EditorKey;
  /** Maps the loaded record to the editable form value. */
  toForm: (data: TData) => TForm;
  /** The form value before the record arrives (and for create mode). */
  initial: TForm;
  /** Structural equality for dirty tracking. Default: deep equality. */
  isEqual?: (a: TForm, b: TForm) => boolean;
  /** Called when a `submit` run throws (the mutation's own toast already ran). */
  onSubmitError?: (error: unknown) => void;
}

export interface EditorForm<TData, TForm> {
  /** The editable value. */
  form: TForm;
  setForm: (next: TForm | ((previous: TForm) => TForm)) => void;
  /** Merge a partial change into the form (object forms). */
  patch: (change: Partial<TForm>) => void;
  /**
   * Fill something the record does not have yet (a default a newer version
   * added) into the form AND into what `dirty` compares against, so it does
   * not count as an edit. Wire a generated form's `onDefaultsFilled` to it.
   * `fill` runs on both values, so an edit made before stays an edit.
   */
  fillDefaults: (fill: (value: TForm) => TForm) => void;
  /** The loaded record, once available. */
  data: TData | undefined;
  /** The loader is fetching its first result (or resolving access). */
  isLoading: boolean;
  /** The record could not be loaded, or the caller may not read it. */
  isError: boolean;
  /** The caller may not read the record (`isError` is also set). */
  isDenied: boolean;
  error: unknown;
  refetch: () => void;
  /** The form has been seeded from a loaded record (false for a create-only editor). */
  isSeeded: boolean;
  /** What was last loaded or saved (the value `dirty` compares against). */
  baseline: TForm;
  /** The form differs from what was last loaded or saved. */
  dirty: boolean;
  /** Throw away edits: back to the last loaded or saved value. */
  reset: () => void;
  /**
   * Treat the form as saved (re-baseline) without running a `submit`. For
   * editors that save through a plain `mutate({ onSuccess })`: pass the value
   * that was SENT, so what was edited while the save ran stays unsaved. Without
   * an argument it is the current form.
   */
  markSaved: (saved?: TForm) => void;
  /** A `submit` run is in flight. */
  isSubmitting: boolean;
  /**
   * Run the save. On success the saved value becomes the new baseline (the
   * form is clean again) and this resolves `true`; when `run` throws it
   * resolves `false` and the form keeps its edits. Report the failure on the
   * mutation itself (`useMutation({ toast: { fail } })`), not here.
   */
  submit: (run: (form: TForm) => Promise<unknown>) => Promise<boolean>;
}

/** Structural equality for plain JSON-like form values. */
export function isDeepEqual(a: unknown, b: unknown): boolean {
  if (Object.is(a, b)) return true;
  if (a instanceof Date && b instanceof Date) {
    return a.getTime() === b.getTime();
  }
  if (
    typeof a !== "object" ||
    typeof b !== "object" ||
    a === null ||
    b === null
  ) {
    return false;
  }
  if (Array.isArray(a) !== Array.isArray(b)) return false;
  if (Array.isArray(a) && Array.isArray(b)) {
    return a.length === b.length && a.every((item, i) => isDeepEqual(item, b[i]));
  }
  const left = a as Record<string, unknown>;
  const right = b as Record<string, unknown>;
  const leftKeys = Object.keys(left);
  if (leftKeys.length !== Object.keys(right).length) return false;
  return leftKeys.every(
    (key) => key in right && isDeepEqual(left[key], right[key]),
  );
}

const SINGLETON_KEY = "editor-form";
const LOADER_OPTIONS: EditorLoaderOptions = { gcTime: 0, keepOnError: true };
const NO_LOADER = (): EditorLoaderResult<never> => staticRead({ state: "idle" });
/** Carries the server's code, so `isRefusal` reads it like a refused call. */
const DENIED_ERROR = Object.assign(new Error("You do not have access to this."), {
  code: "FORBIDDEN",
});

/**
 * `useEditorForm` - the editor page's data lifecycle in one hook: a loader
 * query that cannot serve a stale cache (`gcTime: 0`), one-shot seeding of the
 * form per record (a background refetch never wipes edits), dirty tracking
 * against what was loaded or saved, and a `submit` that re-baselines on
 * success. It replaces the hand-wired `useQuery(..., { gcTime: 0 })` +
 * `useInitOnceForKey` + `useState` + "did it change" bookkeeping.
 *
 * The saving mutation needs no `refetch()`: a mutation already invalidates its
 * owning plugin's queries.
 *
 * ```tsx
 * const client = usePluginClient(StationApi);
 * const editor = useEditorForm({
 *   useLoader: (options) => client.getStation.useGatedQuery({ id }, options),
 *   toForm: (station) => ({ name: station.name }),
 *   initial: { name: "" },
 * });
 * const save = client.updateStation.useMutation({
 *   toast: { ok: "Station saved", fail: "Failed to save station" },
 * });
 * <Button
 *   disabled={!editor.dirty || editor.isSubmitting}
 *   onClick={() => editor.submit((form) => save.mutateAsync({ id, ...form }))}
 * >
 *   Save
 * </Button>
 * ```
 */
export function useEditorForm<TData, TForm>({
  useLoader,
  data: providedData,
  key,
  toForm,
  initial,
  isEqual = isDeepEqual,
  onSubmitError,
}: UseEditorFormOptions<TData, TForm>): EditorForm<TData, TForm> {
  // `useLoader` is fixed per call site (a hook), so the call order is stable.
  const loader: EditorLoaderResult<TData | null | undefined> = (useLoader ?? NO_LOADER)(
    LOADER_OPTIONS,
  );
  const loaded =
    loader.state === "ready" && !loader.isPlaceholderData
      ? (loader.data ?? undefined)
      : undefined;
  const record = loaded ?? providedData ?? undefined;
  const dataUpdatedAt = loader.state === "ready" ? loader.dataUpdatedAt : 0;

  const [form, setForm] = useState<TForm>(initial);
  const [baseline, setBaseline] = useState<TForm>(initial);
  const [isSeeded, setIsSeeded] = useState(false);
  const [isSubmitting, setIsSubmitting] = useState(false);

  useInitOnceForKey({
    value: record,
    key: record === undefined
      ? undefined
      : (key?.(record, { dataUpdatedAt }) ??
        SINGLETON_KEY),
    onInit: (loaded) => {
      const seeded = toForm(loaded);
      setForm(seeded);
      setBaseline(seeded);
      setIsSeeded(true);
    },
  });

  const patch = useCallback(
    (change: Partial<TForm>) =>
      setForm((previous) => ({ ...previous, ...change })),
    [],
  );

  const fillDefaults = useCallback((fill: (value: TForm) => TForm) => {
    setForm((previous) => fill(previous));
    setBaseline((previous) => fill(previous));
  }, []);

  const reset = useCallback(() => setForm(baseline), [baseline]);
  const markSaved = useCallback((saved: TForm = form) => setBaseline(saved), [form]);

  const submit = useCallback(
    async (run: (value: TForm) => Promise<unknown>): Promise<boolean> => {
      const submitted = form;
      setIsSubmitting(true);
      try {
        await run(submitted);
        setBaseline(submitted);
        return true;
      } catch (error) {
        onSubmitError?.(error);
        return false;
      } finally {
        setIsSubmitting(false);
      }
    },
    [form, onSubmitError],
  );

  return {
    form,
    setForm,
    patch,
    fillDefaults,
    data: record,
    isLoading: loader.state === "loading",
    isError: loader.state === "error" || loader.state === "denied",
    isDenied: loader.state === "denied",
    error:
      loader.state === "error"
        ? loader.error
        : loader.state === "denied"
          ? DENIED_ERROR
          : undefined,
    refetch: () => {
      void loader.refetch();
    },
    isSeeded,
    baseline,
    dirty: !isEqual(form, baseline),
    reset,
    markSaved,
    isSubmitting,
    submit,
  };
}
