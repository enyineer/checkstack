import { countLabel, type ConnectionTestResult } from "@checkstack/common";
import { formatBytes } from "@checkstack/ui";
import type {
  AdapterInfo,
  ClassSelection,
  GcSummary,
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

/** The sentence next to every choice of a storage option: what happens to files already stored. */
export const NEW_FILES_ONLY =
  "Your choice applies to new files. Files that are already stored stay where they are and stay readable, until you move them.";

/** The readable name of a storage option; a page never shows its id. */
export function storageOptionName({
  adapters,
  id,
}: {
  adapters: readonly AdapterInfo[];
  id: string;
}): string {
  return (
    adapters.find((adapter) => adapter.id === id)?.displayName ??
    "A storage option that is not installed"
  );
}

/**
 * What stops files of this size from being stored: a title, and only the next
 * step as text. `undefined` when everything is ready.
 */
export function placeNotice({
  selection,
  adapters,
}: {
  selection: ClassSelection;
  adapters: readonly AdapterInfo[];
}): { title: string; nextStep: string } | undefined {
  if (selection.state === "ready") return undefined;
  const files = sizeClassLabel({ sizeClass: selection.sizeClass });
  if (selection.state === "missing-adapter") {
    return {
      title: `The storage of ${files.toLowerCase()} is not installed`,
      nextStep:
        "Install its plugin again, or choose another option for new files. The files stored there cannot be read until it is back.",
    };
  }
  const chosen = adapters.find((adapter) => adapter.id === selection.adapterId);
  if (chosen) {
    return {
      title: `${files} have no place to go`,
      nextStep: chosen.sizeClasses.includes(selection.sizeClass)
        ? `Set up ${chosen.displayName}, or choose another option.`
        : `${chosen.displayName} cannot store them. Choose another option.`,
    };
  }
  const names = adaptersForClass({ adapters, sizeClass: selection.sizeClass })
    .selectable.map((adapter) => adapter.displayName);
  return {
    title: `${files} have no place to go`,
    nextStep:
      names.length === 0
        ? "Install a plugin that can store them."
        : `Choose ${names.join(" or ")} below.`,
  };
}

/** Shared folders worth a word: with one server there is nobody to share with. */
export function sharedFolders({
  visibility,
}: {
  visibility: readonly PodVisibility[];
}): PodVisibility[] {
  return visibility.filter((entry) => entry.pods.length > 1);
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

/** Why an option cannot store files of this size (shown instead of offering it). */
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
    return `${adapter.displayName} stores small files only (up to ${Math.round(cap / (1024 * 1024))} MB each).`;
  }
  return `${adapter.displayName} cannot store ${sizeClassLabel({ sizeClass }).toLowerCase()}.`;
}

/** The options this size of files may use, and the ones it may not with the reason. */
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

/** How many files sit on one storage option, whatever their size. */
export function filesStoredOn({
  overview,
  adapterId,
}: {
  overview: StorageOverview;
  adapterId: string;
}): number {
  return overview.namespaces
    .flatMap((namespace) => namespace.byAdapter)
    .filter((usage) => usage.adapterId === adapterId)
    .reduce((sum, usage) => sum + usage.objects, 0);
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
  tone: "ok" | "warning";
  headline: string;
  /** Servers that cannot see another running one, with who they miss. */
  blind: { podId: string; thisPod: boolean; missing: string[] }[];
}

/** What to say about a shared folder's visibility across servers. */
export function visibilitySummary({
  visibility,
}: {
  visibility: PodVisibility;
}): VisibilitySummary {
  const count = visibility.pods.length;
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
      headline: `All ${countLabel({ count, singular: "server" })} see the same folder.`,
      blind: [],
    };
  }
  return {
    tone: "warning",
    headline: `${blind.length} of ${countLabel({ count, singular: "server" })} cannot see the files of the others.`,
    blind,
  };
}

/** What a clean-up did, in one or two sentences. */
export function cleanUpResult({ results }: { results: readonly GcSummary[] }): string {
  const sum = (key: "deleted" | "bytesReclaimed" | "keptWithinGrace") =>
    results.reduce((total, entry) => total + entry[key], 0);
  const skipped = results.find((entry) => !entry.ran);
  const deleted = sum("deleted");
  if (deleted === 0 && skipped) return skipped.reason ?? "Nothing was deleted.";
  const kept = sum("keptWithinGrace");
  const result =
    deleted === 0
      ? "There was nothing to clean up."
      : `${countLabel({ count: deleted, singular: "unused file" })} deleted (${formatBytes(sum("bytesReclaimed"))}).`;
  return kept === 0
    ? result
    : `${result} ${countLabel({ count: kept, singular: "unused file" })} ${kept === 1 ? "is" : "are"} too new and ${kept === 1 ? "stays" : "stay"} for now.`;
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
      return "Write a test file";
    }
    case "read": {
      return "Read it back";
    }
    case "verify": {
      return "Compare the content";
    }
    case "delete": {
      return "Delete the test file";
    }
    case "visibility": {
      return "Leave a mark for the other servers";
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

/** Whether the adapter has any settings to fill in (PostgreSQL has none). */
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

/**
 * Whether saving could point the option at another place while files are stored
 * in the current one. A new password or key alone never does.
 */
export function movesStoredFiles({
  schema,
  initial,
  value,
  storedFiles,
}: {
  schema: Record<string, unknown>;
  initial: Record<string, unknown>;
  value: Record<string, unknown>;
  storedFiles: number;
}): boolean {
  if (storedFiles === 0) return false;
  const secrets = new Set(secretFieldKeys({ schema }));
  const plain = (config: Record<string, unknown>) =>
    Object.fromEntries(Object.entries(config).filter(([key]) => !secrets.has(key)));
  return settingsDirty({ initial: plain(initial), value: plain(value) });
}
