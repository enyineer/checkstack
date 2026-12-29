import { sharedState } from "@checkstack/common";
import { useEffect, useSyncExternalStore } from "react";

/**
 * The environment names of this instance, so a platform surface (Home's scope
 * line, an issue chip) can say "Production" instead of an id WITHOUT importing
 * the catalog that owns environments. The catalog reports the list on every
 * shell page; anyone may read a name. UI state of the current tab only.
 */
export interface EnvironmentEntry {
  id: string;
  name: string;
}

const directory = sharedState<{
  /** `undefined` while nobody has loaded the list. */
  entries: readonly EnvironmentEntry[] | undefined;
  listeners: Set<() => void>;
}>({
  key: "frontend-api.environmentDirectory",
  create: () => ({ entries: undefined, listeners: new Set() }),
});

const subscribe = (listener: () => void) => {
  directory.listeners.add(listener);
  return () => {
    directory.listeners.delete(listener);
  };
};
const getSnapshot = () => directory.entries;

function setEntries({ next }: { next: readonly EnvironmentEntry[] | undefined }): void {
  directory.entries = next;
  for (const listener of directory.listeners) listener();
}

/**
 * Report the environments (the catalog does). Pass `undefined` while the list
 * is not loaded: an empty list says there are none. Cleared on unmount.
 */
export function useReportEnvironmentDirectory({
  environments,
}: {
  environments: readonly EnvironmentEntry[] | undefined;
}): void {
  useEffect(() => {
    setEntries({ next: environments });
    return () => setEntries({ next: undefined });
  }, [environments]);
}

const NO_ENTRIES: readonly EnvironmentEntry[] = [];

/** The reported environments (empty until a reporter mounts). */
export function useEnvironmentDirectory(): readonly EnvironmentEntry[] {
  return useKnownEnvironments() ?? NO_ENTRIES;
}

/** The reported environments, or `undefined` while the list is not loaded. */
export function useKnownEnvironments(): readonly EnvironmentEntry[] | undefined {
  return useSyncExternalStore(subscribe, getSnapshot, getSnapshot);
}

/** Name of an environment id, or undefined when it is not (yet) known. */
export function environmentName({
  environments,
  environmentId,
}: {
  environments: readonly EnvironmentEntry[];
  environmentId: string | null | undefined;
}): string | undefined {
  if (!environmentId) return undefined;
  return environments.find((entry) => entry.id === environmentId)?.name;
}
