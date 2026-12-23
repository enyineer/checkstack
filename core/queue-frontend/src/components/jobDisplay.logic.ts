/**
 * Pure presentation logic for the Queue Runtime panel. Status itself comes
 * from the common `jobStateToKind` mapper (completed up, failed down, every
 * other state a neutral word); this module only keeps the small helpers the
 * markup needs, so they stay unit-testable.
 */

/** Returns true when a job has been retried (attempts beyond the first run). */
export const hasRetried = (attempts: number): boolean => attempts > 1;

/** What a broadcast listener's group ends in: `.broadcast.<pod>.<listener>`. */
const INSTANCE_GROUP = /\.broadcast\.[\da-f-]{36}(\.[\da-f-]{36})?$/;

const words = (text: string) => text.replaceAll(/[-_:.]+/g, " ").trim();

/**
 * A readable name for the consumer of a job ("healthcheck.system-cleanup"
 * becomes "Healthcheck: system cleanup"). A broadcast has one consumer per
 * instance, which the raw name shows as ids.
 */
export const humanizeConsumerGroup = ({
  group,
}: {
  group: string | undefined;
}): string => {
  if (!group) return "Not assigned yet";
  const instance = INSTANCE_GROUP.exec(group);
  const [owner = "", ...rest] = (
    instance ? group.slice(0, instance.index) : group
  ).split(".");
  const name = words(owner);
  const title = name.charAt(0).toUpperCase() + name.slice(1);
  if (instance) return `${title}: one instance`;
  return rest.length > 0 ? `${title}: ${words(rest.join(" "))}` : title;
};

/**
 * A readable name for a queue ("oncall-page-step" becomes "Oncall page step"),
 * so the job list never shows a raw queue id.
 */
export const humanizeQueueName = ({ name }: { name: string | undefined }): string => {
  if (!name) return "Unnamed queue";
  const text = words(name);
  return text.charAt(0).toUpperCase() + text.slice(1);
};
