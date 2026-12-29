import {
  emitResourceLifecycle,
  type EmitHookFn,
  type OutboxExecutor,
} from "@checkstack/backend-api";
import { oncallResourceTypes } from "@checkstack/oncall-common";
import type { AttachmentLink } from "./service";

/**
 * The top-level fields of `input` a caller actually set, for the
 * `changedFields` of an `updated` announcement (`id` excluded).
 */
export function changedFieldsOf({
  input,
  fields,
}: {
  input: object;
  fields: readonly string[];
}): string[] {
  const record = input as Record<string, unknown>;
  return fields.filter((field) => record[field] !== undefined);
}

/**
 * An attachment (target -> schedule + policy) is a sub-entity: setting,
 * replacing or removing one is an `updated` of the schedule and the policy it
 * links, never a resource of its own.
 */
export async function emitAttachmentsChanged({
  emitHook,
  links,
  tx,
}: {
  emitHook: EmitHookFn;
  links: ReadonlyArray<AttachmentLink | undefined>;
  /** The transaction that wrote the attachment(s): the events commit with it. */
  tx: OutboxExecutor;
}): Promise<void> {
  const present = links.filter((link): link is AttachmentLink => link !== undefined);
  await emitResourceLifecycle({
    emitHook,
    event: "updated",
    resourceType: oncallResourceTypes.schedule,
    ids: present.map((link) => link.scheduleId),
    changedFields: ["attachments"],
    tx,
  });
  await emitResourceLifecycle({
    emitHook,
    event: "updated",
    resourceType: oncallResourceTypes.policy,
    ids: present.flatMap((link) => (link.policyId ? [link.policyId] : [])),
    changedFields: ["attachments"],
    tx,
  });
}

/** Schedules and policies whose participants or targets changed because a user or a team was deleted. */
export async function emitUserRemoved({
  emitHook,
  scheduleIds,
  policyIds,
  tx,
}: {
  emitHook: EmitHookFn;
  scheduleIds: readonly string[];
  policyIds: readonly string[];
  /** The transaction that removed the user: the events commit with it. */
  tx: OutboxExecutor;
}): Promise<void> {
  await emitResourceLifecycle({
    emitHook,
    event: "updated",
    resourceType: oncallResourceTypes.schedule,
    ids: scheduleIds,
    changedFields: ["layers", "overrides"],
    tx,
  });
  await emitResourceLifecycle({
    emitHook,
    event: "updated",
    resourceType: oncallResourceTypes.policy,
    ids: policyIds,
    changedFields: ["levels"],
    tx,
  });
}
