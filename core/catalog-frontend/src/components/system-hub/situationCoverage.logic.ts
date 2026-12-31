/**
 * What the system page and the preview say when a source of the situation could
 * not be read (an error or the hub's time budget): never an all clear.
 */

/** Plain words per hub source id, in the order they are named. */
const SOURCE_WORDS: ReadonlyArray<readonly [string, string]> = [
  ["healthcheck", "health checks"],
  ["incident", "incidents"],
  ["maintenance", "maintenance windows"],
  ["slo", "SLOs"],
  ["anomaly", "anomalies"],
  ["dependency", "dependencies"],
  ["status-page", "status pages"],
  ["triage", "open issues"],
];

/** The sources behind the "Used by" list. */
const REACH_SOURCES = new Set(["dependency", "status-page"]);

export interface CoverageInput {
  /** `coverage.failedSources` of the situation (hub source ids). */
  failedSources: readonly string[];
  /** `failedSources` of the open issues (`<pluginId>.<source>` ids). */
  failedIssueSources?: readonly string[];
  /** `sourceLabels` of the open issues. */
  issueSourceLabels?: Readonly<Record<string, string>>;
}

export function unreadSourceNames({
  failedSources,
  failedIssueSources = [],
  issueSourceLabels = {},
}: CoverageInput): string[] {
  const failed = new Set(failedSources);
  const unnamed: string[] = [];
  for (const id of failedIssueSources) {
    // id-display: matching a source to its plugin, the id is never shown
    const pluginId = id.split(".")[0] ?? id;
    if (SOURCE_WORDS.some(([known]) => known === pluginId)) {
      failed.add(pluginId);
    } else {
      unnamed.push(issueSourceLabels[id] ?? "another source");
    }
  }
  const named = SOURCE_WORDS.flatMap(([id, word]) =>
    failed.has(id) ? [word] : [],
  );
  const unknown = [...failed].some((id) =>
    SOURCE_WORDS.every(([known]) => known !== id),
  );
  return [...new Set([...named, ...unnamed, ...(unknown ? ["another source"] : [])])];
}

export function coverageWarning(input: CoverageInput): string | undefined {
  const names = unreadSourceNames(input);
  const last = names.pop();
  if (last === undefined) return undefined;
  const list = names.length > 0 ? `${names.join(", ")} and ${last}` : last;
  return `Could not read ${list}. Problems may be missing here.`;
}

export function reachIncomplete({
  failedSources,
}: Pick<CoverageInput, "failedSources">): boolean {
  return failedSources.some((id) => REACH_SOURCES.has(id));
}
