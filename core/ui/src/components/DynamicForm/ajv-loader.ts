import { useEffect, useSyncExternalStore } from "react";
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
let strictOffLoading: Promise<AjvInstance> | undefined;

/** Start (idempotently) loading Ajv; resolves with the shared instance. */
export function loadAjv(): Promise<AjvInstance> {
  strictOffLoading ??= Promise.all([import("ajv"), import("ajv-formats")]).then(
    ([ajvModule, formatsModule]) => {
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
      for (const listener of listeners) listener();
      return instance;
    },
  );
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
    (listener) => {
      listeners.add(listener);
      return () => listeners.delete(listener);
    },
    () => strictOff !== undefined,
    () => false,
  );
}
