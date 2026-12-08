import { useCallback, useSyncExternalStore } from "react";
import { useSearchParams } from "react-router";
import type { TriageScope } from "@checkstack/triage-common";
import {
  parseScope,
  requestedScope,
  SCOPE_PARAM,
  SCOPE_STORAGE_KEY,
} from "../logic/scope.logic";

// The stored scope is shared by Home, the sidebar badge and the favicon, so a
// change on Home updates the badge at once (same tab: listeners; other tabs:
// the `storage` event). Per browser, by design: the choice is a view
// preference, not shared state (see state-and-scale: nothing reads it on the
// server).
const listeners = new Set<() => void>();

function readStored(): string | null {
  try {
    return globalThis.localStorage?.getItem(SCOPE_STORAGE_KEY) ?? null;
  } catch {
    return null;
  }
}

function writeStored(scope: TriageScope): void {
  try {
    globalThis.localStorage?.setItem(SCOPE_STORAGE_KEY, scope);
  } catch {
    // Storage unavailable (private mode): the URL still carries the choice.
  }
  for (const listener of listeners) listener();
}

function subscribe(listener: () => void): () => void {
  listeners.add(listener);
  const onStorage = (event: StorageEvent) => {
    if (event.key === SCOPE_STORAGE_KEY) listener();
  };
  globalThis.addEventListener?.("storage", onStorage);
  return () => {
    listeners.delete(listener);
    globalThis.removeEventListener?.("storage", onStorage);
  };
}

/** The user's last chosen Home scope (this browser), or undefined. */
export function useStoredScope(): TriageScope | undefined {
  const raw = useSyncExternalStore(subscribe, readStored, () => null);
  return parseScope({ value: raw });
}

/**
 * Home's scope: `?scope=` wins, else the stored choice, else undefined (the
 * server picks My teams or All). `setScope` writes both, so the choice is
 * shareable as a link and remembered for the next visit.
 */
export function useHomeScope(): {
  requested: TriageScope | undefined;
  setScope: (scope: TriageScope) => void;
} {
  const [searchParams, setSearchParams] = useSearchParams();
  const stored = useStoredScope();
  const requested = requestedScope({
    urlValue: searchParams.get(SCOPE_PARAM),
    storedValue: stored,
  });
  const setScope = useCallback(
    (scope: TriageScope) => {
      writeStored(scope);
      setSearchParams((previous) => {
        const next = new URLSearchParams(previous);
        next.set(SCOPE_PARAM, scope);
        return next;
      });
    },
    [setSearchParams],
  );
  return { requested, setScope };
}
