import { countLabel } from "@checkstack/common";
import type { ApplicationUsage } from "@checkstack/auth-common";

/** How many names the question shows before it counts the rest. */
export const USES_SHOWN = 8;

/** What the "Delete application" question says about who still needs it. */
export interface ApplicationDeleteFacts {
  /** The sentences on what is lost. */
  loses: string;
  /** Things to name, at most {@link USES_SHOWN}. */
  shown: ApplicationUsage["uses"];
  /** The line under the names: how many more there are, or what is not known. */
  more?: string;
}

/**
 * What to say before an application is deleted. `usage` is undefined when it
 * could not be read: then the question says so, never that nothing uses it.
 */
export function applicationDeleteFacts({
  usage,
}: {
  usage: ApplicationUsage | undefined;
}): ApplicationDeleteFacts {
  const gone = "Its secret stops working at once.";
  const unknown =
    "Checkstack could not find out what runs as it. Whatever does stops working.";
  if (!usage) return { loses: `${gone} ${unknown}`, shown: [] };

  const total = usage.uses.length + usage.hiddenCount;
  if (total === 0) {
    return { loses: usage.complete ? gone : `${gone} ${unknown}`, shown: [] };
  }
  const shown = usage.uses.slice(0, USES_SHOWN);
  const notShown = total - shown.length;
  const more = [
    ...(notShown > 0 && shown.length > 0 ? [`And ${notShown} more.`] : []),
    ...(shown.length === 0 ? ["You do not have access to see which."] : []),
    ...(usage.complete ? [] : ["There may be more: not everything could be checked."]),
  ].join(" ");
  return {
    loses: `${gone} ${countLabel({ count: total, singular: "thing" })} ${
      total === 1 ? "runs as it and stops" : "run as it and stop"
    } working.`,
    shown,
    ...(more === "" ? {} : { more }),
  };
}
