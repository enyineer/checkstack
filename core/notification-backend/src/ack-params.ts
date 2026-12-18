import type { NotificationAcknowledgeAction } from "@checkstack/notification-backend-api";

/**
 * The `params` of an acknowledge button are stored with its handle until the
 * button is clicked (up to a week), so they carry the version of the action's
 * params schema they were written with. A click after an upgrade migrates them
 * through the action's own migrations instead of failing.
 */

/** Validate the params a notification attaches and stamp the schema version. */
export function prepareAckParams({
  action,
  params,
}: {
  action: NotificationAcknowledgeAction;
  params: unknown;
}):
  | { ok: true; params: Record<string, unknown>; paramsVersion: number }
  | { ok: false } {
  const parsed = action.params.safeValidate(params);
  if (!parsed.success) return { ok: false };
  const data = parsed.data;
  if (typeof data !== "object" || data === null || Array.isArray(data)) {
    return { ok: false };
  }
  return {
    ok: true,
    params: { ...data },
    paramsVersion: action.params.version,
  };
}

/** Read the stored params of a handle, migrated to the action's current schema. */
export async function readAckParams({
  action,
  stored,
}: {
  action: NotificationAcknowledgeAction;
  stored: { params: Record<string, unknown>; paramsVersion: number };
}): Promise<{ ok: true; params: unknown } | { ok: false }> {
  const parsed = await action.params.safeParse({
    version: stored.paramsVersion,
    data: stored.params,
  });
  return parsed.success ? { ok: true, params: parsed.data } : { ok: false };
}
