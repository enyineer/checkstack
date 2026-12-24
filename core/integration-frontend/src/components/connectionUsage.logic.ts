import { countLabel } from "@checkstack/common";
import type { ConnectionUsage } from "@checkstack/integration-common";

/** How many names the question shows before it counts the rest. */
export const USES_SHOWN = 8;

/** What the "Delete connection" question says about who still needs it. */
export interface ConnectionDeleteFacts {
  /** The one sentence on what is lost. */
  loses: string;
  /** Things to name, at most {@link USES_SHOWN}. */
  shown: ConnectionUsage["uses"];
  /** The line under the names: how many more there are, or what is not known. */
  more?: string;
}

/**
 * What to say before a connection is deleted. `usage` is undefined when it
 * could not be read: then the question says so and never that nothing uses it.
 */
export function connectionDeleteFacts({
  usage,
}: {
  usage: ConnectionUsage | undefined;
}): ConnectionDeleteFacts {
  const gone = "Its address and credentials are deleted.";
  const unknown =
    "Checkstack could not find out what uses it. Whatever does stops working.";
  if (!usage) return { loses: `${gone} ${unknown}`, shown: [] };

  const total = usage.uses.length + usage.hiddenCount;
  if (total === 0) {
    return { loses: `${gone} ${usage.complete ? "Nothing uses it." : unknown}`, shown: [] };
  }
  const shown = usage.uses.slice(0, USES_SHOWN);
  const notShown = usage.uses.length - shown.length;
  const more = [
    ...(notShown > 0 ? [`And ${notShown} more.`] : []),
    ...(usage.hiddenCount > 0
      ? [
          shown.length === 0
            ? `You do not have access to ${usage.hiddenCount === 1 ? "it" : "them"}.`
            : `And ${usage.hiddenCount} more that you do not have access to.`,
        ]
      : []),
    ...(usage.complete ? [] : ["There may be more: not everything could be checked."]),
  ].join(" ");
  return {
    loses: `${gone} ${countLabel({ count: total, singular: "thing" })} ${
      total === 1 ? "uses it and stops" : "use it and stop"
    } working.`,
    shown,
    ...(more === "" ? {} : { more }),
  };
}
