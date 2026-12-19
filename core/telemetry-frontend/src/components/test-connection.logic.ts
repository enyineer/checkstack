/**
 * A stable key for a dry-run input. The editor shows a test verdict only while
 * the form still holds the config that was tested: a "passed" for an old URL
 * next to a new, untested URL reads as a pass for the new one.
 */
export function testInputKey({
  sourceTypeId,
  config,
  sourceId,
}: {
  sourceTypeId: string;
  config: Record<string, unknown>;
  sourceId?: string;
}): string {
  return JSON.stringify([sourceTypeId, sourceId ?? null, sortKeys(config)]);
}

function sortKeys(value: unknown): unknown {
  if (Array.isArray(value)) return value.map((item) => sortKeys(item));
  if (value !== null && typeof value === "object") {
    const entries = Object.entries(value);
    entries.sort(([a], [b]) => a.localeCompare(b));
    return Object.fromEntries(entries.map(([key, item]) => [key, sortKeys(item)]));
  }
  return value;
}

/** Whether the last verdict still describes what the form holds now. */
export function isVerdictCurrent({
  testedKey,
  currentKey,
}: {
  testedKey: string | undefined;
  currentKey: string;
}): boolean {
  return testedKey !== undefined && testedKey === currentKey;
}
