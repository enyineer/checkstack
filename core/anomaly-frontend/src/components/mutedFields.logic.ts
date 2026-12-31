import { sharedFieldPath } from "@checkstack/anomaly-common";

/**
 * The stored mutes that silence a field, as the server applies them: a mute of
 * the field itself, and one of the path every check item of its type shares.
 * Empty when the field is not muted. The mute of the whole system (`""`) is
 * separate. Unmuting a field means removing all of these.
 */
export function mutesOfField({
  mutedPaths,
  fieldPath,
}: {
  mutedPaths: ReadonlySet<string>;
  fieldPath: string;
}): string[] {
  return [...new Set([fieldPath, sharedFieldPath({ fieldPath })])].filter(
    (path) => mutedPaths.has(path),
  );
}
