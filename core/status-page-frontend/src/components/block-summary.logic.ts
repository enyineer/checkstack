import { countLabel } from "@checkstack/common";

/**
 * The one-line summary a collapsed builder block shows: its heading (or the
 * widget's name) and what it is set to show, read from the config without
 * knowing any widget: every list the config holds becomes a count ("3 systems",
 * "1 group"), in the order the config lists them. A list of objects is named
 * after what each of them points at (`{ systemId }` is a system). Pure.
 */

/** "systemIds" -> "system", "excludedSystemIds" -> "excluded system", "items" -> "item". */
export function configListNoun({ key }: { key: string }): string {
  const base = key.replace(/Ids?$/, "").replace(/s$/, "");
  const words = base.replaceAll(/([a-z0-9])([A-Z])/g, "$1 $2").toLowerCase().trim();
  return words === "" ? "item" : words;
}

/** "system" for entries that all point at one with `systemId`; else the key's own noun. */
function listNoun({ key, entries }: { key: string; entries: readonly unknown[] }): string {
  const [first] = entries;
  const reference =
    typeof first === "object" && first !== null
      ? Object.keys(first).find((name) => /[a-z]Id$/.test(name))
      : undefined;
  return configListNoun({ key: reference ?? key });
}

/** The counts of the lists a block config holds ("3 systems, 1 group"); empty when it has none. */
export function configCounts({
  config,
}: {
  config: Readonly<Record<string, unknown>>;
}): string[] {
  return Object.entries(config).flatMap(([key, value]) =>
    Array.isArray(value) && value.length > 0
      ? [countLabel({ count: value.length, singular: listNoun({ key, entries: value }) })]
      : [],
  );
}

export function blockSummary({
  label,
  displayName,
  config,
}: {
  /** The block's own heading, when the author set one. */
  label?: string | undefined;
  displayName: string;
  config: Readonly<Record<string, unknown>>;
}): string {
  const heading = label?.trim();
  const counts = configCounts({ config });
  // A heading that repeats the widget's name ("Incidents (Incidents)") adds nothing.
  const named =
    heading && heading.toLowerCase() !== displayName.toLowerCase()
      ? `${heading} (${displayName})`
      : displayName;
  const parts = [named];
  if (counts.length > 0) parts.push(counts.join(", "));
  return parts.join(" · ");
}
