import { useCallback, useEffect, useRef, useState, useSyncExternalStore } from "react";
import type Ajv from "ajv";

/**
 * Lazily loaded Ajv (+ `ajv-formats`), ~185 KB that no first route needs: a
 * schema-driven form validates on submit, long after it mounted.
 *
 * The validators in `schemaValidation.logic.ts` and `JsonField.tsx` stay
 * synchronous: they use {@link getAjv} when it is ready, and forms call
 * {@link loadAjv} on mount so it is ready well before the first submit. Until
 * it is, client-side JSON-Schema validation is skipped (the server validates
 * the same schema authoritatively and the form maps its errors inline).
 */
type AjvInstance = Ajv;

function unwrapDefault<T>(value: T | { default: T }): T {
  return typeof value === "object" && value !== null && "default" in value
    ? value.default
    : value;
}

/** @perCopy a lazily loaded validator and who waits for it. */
let strictOff: AjvInstance | undefined;
/** @perCopy a lazily loaded validator and who waits for it. */
const listeners = new Set<() => void>();
/** @perCopy a lazily loaded validator and who waits for it. */
let strictOffLoading: Promise<void> | undefined;

function notify(): void {
  for (const listener of listeners) listener();
}

function subscribe(listener: () => void): () => void {
  listeners.add(listener);
  return () => listeners.delete(listener);
}

/** A form asked for the validator and it has not arrived yet. */
function isAjvLoading(): boolean {
  return strictOff === undefined && strictOffLoading !== undefined;
}

/** Start (idempotently) loading Ajv; resolves once {@link getAjv} has it. */
export function loadAjv(): Promise<void> {
  strictOffLoading ??= Promise.all([import("ajv"), import("ajv-formats")])
    .then(([ajvModule, formatsModule]) => {
      // ajv / ajv-formats are CJS: depending on the bundler's interop the
      // dynamic-import namespace's `default` is the export itself or the
      // `module.exports` object holding it under `default`.
      const AjvCtor = unwrapDefault(ajvModule.default);
      const instance = new AjvCtor({
        allErrors: true,
        strict: false,
        validateSchema: false,
      });
      unwrapDefault(formatsModule.default)(instance);
      strictOff = instance;
      notify();
    })
    .catch((error: unknown) => {
      // Not "loading" any more: the next submit tries again.
      strictOffLoading = undefined;
      notify();
      throw error;
    });
  return strictOffLoading;
}

/**
 * Forget the loaded instance so a test can observe the "still loading" state
 * regardless of which other test file in the shared process loaded Ajv first.
 * Test-only: not exported from the package barrel.
 */
export function resetAjvForTest(): void {
  strictOff = undefined;
  strictOffLoading = undefined;
}

/** The shared Ajv instance, or `undefined` while it is still loading. */
export function getAjv(): AjvInstance | undefined {
  return strictOff;
}

/**
 * Start loading Ajv and re-render the caller once it is ready. Call it in every
 * component that computes validation problems DURING RENDER (a page deriving
 * `connectionEditorIssues`, a section list deriving `schemaSectionIssues`):
 * without it, problems computed before Ajv arrived would stay stale until
 * something else re-rendered.
 */
export function useAjvReady(): boolean {
  useEffect(() => {
    void loadAjv();
  }, []);
  return useSyncExternalStore(
    subscribe,
    () => strictOff !== undefined,
    () => false,
  );
}

/**
 * Renders between the arrival of the validator and the save. A page either
 * computes problems while rendering, or a form reports them to it from an
 * effect: a list item to its form (1), the form to the page (2), and the page
 * renders them (3). React batches the updates of one commit, so counting
 * commits is exact, no matter how slow the machine is.
 */
const REPORT_COMMITS = 3;

/**
 * A save that never gets lost: it runs at once, or, when a form of the page is
 * still loading its validator, as soon as that has arrived and the page has
 * rendered the problems it finds. Without it, a fast click on Save did nothing.
 * `hold` is the page's own reason to wait: a form is not even there yet.
 */
export function useAfterValidatorLoad(run: () => void, { hold = false }: { hold?: boolean } = {}): () => void {
  const validatorLoading = useSyncExternalStore(subscribe, isAjvLoading, () => false);
  const loading = validatorLoading || hold;
  const held = useRef(hold);
  held.current = hold;
  /** Commits left before the save runs; `undefined` when none is waiting. */
  const [waiting, setWaiting] = useState<number>();
  const latest = useRef(run);
  latest.current = run;
  useEffect(() => {
    if (waiting === undefined || loading) return;
    if (waiting > 0) {
      setWaiting(waiting - 1);
      return;
    }
    setWaiting(undefined);
    latest.current();
  }, [waiting, loading]);
  return useCallback(() => {
    if (held.current || isAjvLoading()) setWaiting(REPORT_COMMITS);
    else latest.current();
  }, []);
}
