import { QUEUE_MAX_PRIORITY } from "@checkstack/queue-api";

/**
 * How this backend maps the queue contract onto BullMQ's names and numbers.
 *
 * One Checkstack queue is several BullMQ queues:
 *
 * - The INBOX, `<keyPrefix>:<queue>:*`. Every enqueue and every recurring
 *   schedule lands here. It is the one BullMQ queue that releases before 1.0
 *   used for everything, so their jobs and schedules need no migration.
 * - One GROUP QUEUE per consumer group, `<keyPrefix>:<queue>:group:<group>:*`.
 *   The router copies each due inbox job into every one of them.
 *
 * A queue name cannot contain `:` (BullMQ refuses it), so the `:group:` segment
 * can never collide with another queue's keys.
 */

/** BullMQ builds keys as `<prefix>:<queueName>:<type>`. */
export function groupQueuePrefix({
  keyPrefix,
  queueName,
}: {
  keyPrefix: string;
  queueName: string;
}): string {
  return `${keyPrefix}:${queueName}:group`;
}

/** The Redis hash holding the registered consumer groups of a queue. */
export function groupRegistryKey({
  keyPrefix,
  queueName,
}: {
  keyPrefix: string;
  queueName: string;
}): string {
  return `${keyPrefix}:${queueName}:consumer-groups`;
}

/**
 * Set while jobs that were queued before the first group registered wait for
 * the rest of the groups, by whichever pod came first. Every pod reads it: a
 * registered group alone does not say that the others registered as well.
 */
export function heldJobsKey({
  keyPrefix,
  queueName,
}: {
  keyPrefix: string;
  queueName: string;
}): string {
  return `${keyPrefix}:${queueName}:held-jobs`;
}

/** Held by the pod that moves a queue's jobs to another backend. */
export function moveLockKey({
  keyPrefix,
  queueName,
}: {
  keyPrefix: string;
  queueName: string;
}): string {
  return `${keyPrefix}:${queueName}:move-lock`;
}

/** The hash of every queue name and when a pod last had it open. */
export function queueIndexKey({ keyPrefix }: { keyPrefix: string }): string {
  return `${keyPrefix}:queue-index`;
}

/** Holds a random id, written once: it is gone when Redis lost its data. */
export function storageIdKey({ keyPrefix }: { keyPrefix: string }): string {
  return `${keyPrefix}:storage-id`;
}

/** Held by the pod whose turn the housekeeping is. */
export function housekeepingLockKey({
  keyPrefix,
}: {
  keyPrefix: string;
}): string {
  return `${keyPrefix}:housekeeping-lock`;
}

/**
 * BullMQ refuses `:` in queue names and job ids. Reversible, so two groups can
 * never share one queue.
 */
function escapeColons(value: string): string {
  return value.replaceAll("%", "%25").replaceAll(":", "%3A");
}

export function groupQueueName({ group }: { group: string }): string {
  return escapeColons(group);
}

/**
 * The id of a group's copy of an inbox job. Derived from the inbox job, so a
 * router that runs twice for one job (its pod died half way) adds each copy
 * once. Prefixed because BullMQ also refuses ids that are integers, which is
 * what the inbox jobs of older releases have.
 */
export function deliveryJobId({ inboxJobId }: { inboxJobId: string }): string {
  return `d-${escapeColons(inboxJobId)}`;
}

/**
 * The schedule a delivered job is a run of. BullMQ calls the run of a schedule
 * `repeat:<schedule>:<time>`, and the delivery keeps that id.
 */
export function scheduleIdOf({
  deliveryId,
}: {
  deliveryId: string | undefined;
}): string | undefined {
  return /^repeat:(.+):\d+$/.exec(deliveryId ?? "")?.[1];
}

/**
 * Names the inbox jobs and schedules this version writes. Older releases named
 * them after the queue; the router and the readers tell the two apart by it
 * (the priority numbers mean different things).
 */
export const INBOX_JOB_NAME = "checkstack.v2";

/**
 * Checkstack: 0 to 1000, higher first. BullMQ: 1 to 2^21, LOWER first, and 0
 * (unset) goes before all of them - so every job needs an explicit value.
 */
export function toBullPriority({ priority }: { priority: number | undefined }): number {
  return QUEUE_MAX_PRIORITY + 1 - (priority ?? 0);
}

/**
 * The Checkstack priority of an inbox job or schedule. Older releases passed the
 * caller's number to BullMQ unchanged.
 */
export function fromBullPriority({
  bullPriority,
  jobName,
}: {
  bullPriority: number | undefined;
  jobName: string | undefined;
}): number {
  const raw = bullPriority ?? 0;
  const priority = jobName === INBOX_JOB_NAME ? QUEUE_MAX_PRIORITY + 1 - raw : raw;
  return Math.min(QUEUE_MAX_PRIORITY, Math.max(0, priority));
}

/** Ends the running blocking read of one process, see `MarkerReader`. */
export function wakeKey({ keyPrefix }: { keyPrefix: string }): string {
  return `${keyPrefix}:wake:${crypto.randomUUID()}`;
}
