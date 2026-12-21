import { countLabel, type ConnectionTestResult } from "@checkstack/common";
import type {
  AdapterInfo,
  MoveState,
  PodVisibility,
  ProbeResult,
  StorageOverview,
  StorageSizeClass,
} from "@checkstack/storage-common";

/** The label of a size class as the page names it. */
export function sizeClassLabel({
  sizeClass,
}: {
  sizeClass: StorageSizeClass;
}): string {
  return sizeClass === "small" ? "Small files" : "Large files";
}

/** One line on what the class holds. */
export function sizeClassHint({
  sizeClass,
}: {
  sizeClass: StorageSizeClass;
}): string {
  return sizeClass === "small"
    ? "Kilobytes to a few megabytes, such as script package archives."
    : "Tens of megabytes to gigabytes, such as speech models and engine files.";
}

/** Why an adapter cannot hold a class (shown instead of offering it). */
export function exclusionReason({
  adapter,
  sizeClass,
}: {
  adapter: AdapterInfo;
  sizeClass: StorageSizeClass;
}): string | undefined {
  if (adapter.sizeClasses.includes(sizeClass)) return undefined;
  const cap = adapter.capabilities.maxObjectBytes;
  if (sizeClass === "large" && cap !== null) {
    return `${adapter.displayName} holds small files only (${Math.round(cap / (1024 * 1024))} MB per file).`;
  }
  const tier = sizeClass;
  return `${adapter.displayName} cannot hold the ${tier} class of files.`;
}

/** The adapters a class may use, and the ones it may not with the reason. */
export function adaptersForClass({
  adapters,
  sizeClass,
}: {
  adapters: readonly AdapterInfo[];
  sizeClass: StorageSizeClass;
}): {
  selectable: AdapterInfo[];
  excluded: { adapter: AdapterInfo; reason: string }[];
} {
  const selectable: AdapterInfo[] = [];
  const excluded: { adapter: AdapterInfo; reason: string }[] = [];
  for (const adapter of adapters) {
    const reason = exclusionReason({ adapter, sizeClass });
    if (reason) excluded.push({ adapter, reason });
    else selectable.push(adapter);
  }
  return { selectable, excluded };
}

/** Files of a class that sit on an adapter other than the class's chosen one. */
export function movePending({
  overview,
  sizeClass,
}: {
  overview: StorageOverview;
  sizeClass: StorageSizeClass;
}): { objects: number; bytes: number } {
  const target = overview.classes.find(
    (entry) => entry.sizeClass === sizeClass,
  )?.adapterId;
  if (!target) return { objects: 0, bytes: 0 };
  let objects = 0;
  let bytes = 0;
  for (const namespace of overview.namespaces) {
    if (namespace.sizeClass !== sizeClass) continue;
    for (const usage of namespace.byAdapter) {
      if (usage.adapterId === target) continue;
      objects += usage.objects;
      bytes += usage.bytes;
    }
  }
  return { objects, bytes };
}

/** Files stored in a class at all (turning large storage off needs zero). */
export function storedObjects({
  overview,
  sizeClass,
}: {
  overview: StorageOverview;
  sizeClass: StorageSizeClass;
}): number {
  return overview.namespaces
    .filter((namespace) => namespace.sizeClass === sizeClass)
    .reduce((sum, namespace) => sum + namespace.objects, 0);
}

/** Move progress as a whole percent (0 to 100). */
export function moveProgressPercent({ move }: { move: MoveState }): number {
  if (move.status === "completed") return 100;
  if (move.total <= 0) return 0;
  return Math.min(100, Math.floor((move.moved / move.total) * 100));
}

/** Whether any move is running (the page polls while this is true). */
export function anyMoveRunning({
  overview,
}: {
  overview: StorageOverview | undefined;
}): boolean {
  return overview?.moves.some((move) => move.status === "running") ?? false;
}

export interface VisibilitySummary {
  tone: "ok" | "warning" | "info";
  headline: string;
  /** Instances that cannot see a running peer, with who they miss. */
  blind: { podId: string; thisPod: boolean; missing: string[] }[];
}

/** What to say about a shared folder's visibility across instances. */
export function visibilitySummary({
  visibility,
}: {
  visibility: PodVisibility;
}): VisibilitySummary {
  const count = visibility.pods.length;
  if (count === 0) {
    return {
      tone: "info",
      headline:
        "No instance has reported yet. This takes up to 30 seconds after the folder is chosen.",
      blind: [],
    };
  }
  const blind = visibility.pods
    .filter((pod) => pod.missingPodIds.length > 0)
    .map((pod) => ({
      podId: pod.podId,
      thisPod: pod.thisPod,
      missing: pod.missingPodIds,
    }));
  if (blind.length === 0) {
    return {
      tone: "ok",
      headline:
        count === 1
          ? "Single instance: it reads and writes the folder."
          : `All ${countLabel({ count, singular: "instance" })} see the same folder.`,
      blind: [],
    };
  }
  return {
    tone: "warning",
    headline: `${blind.length} of ${countLabel({ count, singular: "instance" })} cannot see the files of the others.`,
    blind,
  };
}

/** How the connection test names its steps. */
export function probeStepLabel({
  name,
}: {
  name: ProbeResult["steps"][number]["name"];
}): string {
  switch (name) {
    case "connect": {
      return "Connect";
    }
    case "write": {
      return "Write a probe file";
    }
    case "read": {
      return "Read it back";
    }
    case "verify": {
      return "Compare the bytes";
    }
    case "delete": {
      return "Delete the probe file";
    }
    case "visibility": {
      return "Instance marker";
    }
  }
}

/** The probe as the shared connection-test panel shows it. */
export function probeToTestResult({
  result,
}: {
  result: ProbeResult;
}): ConnectionTestResult {
  const failed = result.steps.find((step) => !step.ok);
  return {
    ok: result.ok,
    message: result.message,
    ...(result.durationMs === undefined
      ? {}
      : { durationMs: result.durationMs }),
    ...(failed?.message
      ? {
          details: `${probeStepLabel({ name: failed.name })}: ${failed.message}`,
        }
      : {}),
  };
}

/** The classes an adapter may be used for (for the "Use for ..." shortcuts). */
export function usableClasses({
  adapter,
}: {
  adapter: AdapterInfo;
}): StorageSizeClass[] {
  return adapter.sizeClasses.toSorted();
}

interface SchemaProperty {
  "x-secret"?: boolean;
}

/** The fields of an adapter's settings schema that hold credentials. */
export function secretFieldKeys({
  schema,
}: {
  schema: Record<string, unknown>;
}): string[] {
  const properties = (schema.properties ?? {}) as Record<
    string,
    SchemaProperty
  >;
  return Object.entries(properties)
    .filter(([, property]) => property["x-secret"] === true)
    .map(([key]) => key);
}

/** Whether the adapter has any settings to fill in (Postgres has none). */
export function hasSettings({
  schema,
}: {
  schema: Record<string, unknown>;
}): boolean {
  return (
    Object.keys((schema.properties ?? {}) as Record<string, unknown>).length > 0
  );
}

/**
 * The secrets a saved adapter already holds: leaving them blank keeps them.
 * The redacted read never carries a secret, so the server lists which ones are
 * really stored; an optional secret never saved reads as empty, not "stored".
 */
export function keptSecretKeys({
  storedSecretFields,
}: {
  storedSecretFields: readonly string[];
}): string[] {
  return [...storedSecretFields];
}

const blank = (item: unknown) =>
  item === undefined || item === null || item === "";

/** Whether the draft differs from what the form started with (blank equals missing). */
export function settingsDirty({
  initial,
  value,
}: {
  initial: Record<string, unknown>;
  value: Record<string, unknown>;
}): boolean {
  for (const key of new Set([...Object.keys(initial), ...Object.keys(value)])) {
    if (blank(initial[key]) && blank(value[key])) continue;
    if (JSON.stringify(initial[key]) !== JSON.stringify(value[key]))
      return true;
  }
  return false;
}
