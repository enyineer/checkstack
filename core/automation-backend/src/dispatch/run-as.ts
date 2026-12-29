/**
 * What a run may see: everything an event or the live state tells an
 * automation passes the read access of its service account first, the same
 * access its actions are held to. A payload is stored with the run and shown to
 * everybody who can open the automation, so it is checked before a run exists.
 */
import type { InferClient } from "@checkstack/common";
import type { AuthApi } from "@checkstack/auth-common";
import type {
  RegisteredTrigger,
  RunAsAccess,
  RunAsRequirement,
  RunAsRule,
} from "@checkstack/automation-backend-api";
import {
  createRunAsAccess,
  runAsProblems,
} from "@checkstack/automation-backend-api";
import {
  extractEntityRefsFromJsonSchema,
  RUN_SUBJECT_KINDS,
  type EntityChanged,
} from "@checkstack/automation-common";
import type { EntityReadArgs } from "../entity/registry";
import type { DispatchDeps } from "./types";

/**
 * The catalog's own rules for a system. The platform names them by id: it
 * cannot import the plugin that owns systems.
 */
export function systemRule(level: "read" | "operate"): RunAsRule {
  return {
    pluginId: "catalog",
    resource: "system",
    level,
    qualifiedId: `${RUN_SUBJECT_KINDS.system}.${level}`,
    resourceLabel: "System",
    resourceLabelPlural: "Systems",
  };
}

/**
 * Looks a service account up with its current rules and team roles. Both reads
 * go through the auth plugin's own client, which throws on an error: the core
 * `AuthService` would answer "may read nothing" and lose the event for good.
 */
export function createRunAsAccessResolver({
  auth,
}: {
  auth: Pick<
    InferClient<typeof AuthApi>,
    "enrichApplicationPrincipal" | "listAccessibleObjectIds"
  >;
}): DispatchDeps["resolveRunAsAccess"] {
  return async (applicationId) => {
    const enriched = await auth.enrichApplicationPrincipal({ applicationId });
    if (!enriched) return;
    return createRunAsAccess({
      principal: { type: "application", ...enriched },
      auth,
    });
  };
}

/** The service account of an automation, looked up now. */
export type RunAsAccount =
  | { state: "found"; access: RunAsAccess }
  | { state: "unset"; access?: undefined }
  | { state: "deleted"; access?: undefined };

/**
 * Look the automation's service account up. A failed lookup throws, so the
 * caller's queue tries again: an error is not "the account is gone".
 */
export async function resolveRunAsAccount({
  deps,
  runAs,
}: {
  deps: Pick<DispatchDeps, "resolveRunAsAccess">;
  runAs: string | null;
}): Promise<RunAsAccount> {
  if (!runAs) return { state: "unset" };
  const access = await deps.resolveRunAsAccess(runAs);
  return access ? { state: "found", access } : { state: "deleted" };
}

/** What a run that must not go on says. */
export const RUN_AS_DELETED_ERROR =
  "The service account this automation runs as was deleted. Pick another one under Run as.";
export const RUN_AS_UNSET_ERROR =
  "The automation has no service account, so it may not read what this event is about. Pick one under Run as.";

/** The systems a health id (`<system>` or `<system>::<environment>`) is about. */
const systemOfHealthId = (id: string): string => id.split("::", 1)[0] ?? id;

/** The health ids whose system the service account may read. */
export async function readableHealthIds({
  ids,
  runAsAccess,
}: {
  ids: readonly string[];
  runAsAccess: RunAsAccess | undefined;
}): Promise<string[]> {
  if (!runAsAccess) return [];
  const readable = await runAsAccess.accessibleIds({
    rule: systemRule("read"),
    ids: ids.map((id) => systemOfHealthId(id)),
  });
  return ids.filter((id) => readable.has(systemOfHealthId(id)));
}

/** What the service account must be allowed to read to receive `payload`. */
export function triggerReadRequirements({
  trigger,
  payload,
}: {
  trigger: RegisteredTrigger | undefined;
  payload: Record<string, unknown>;
}): readonly RunAsRequirement[] {
  if (!trigger) return [];
  if (trigger.reads) return trigger.reads({ payload });
  const systems = extractEntityRefsFromJsonSchema({
    jsonSchema: trigger.payloadJsonSchema,
    data: payload,
    kind: RUN_SUBJECT_KINDS.system,
  });
  return systems.length === 0
    ? []
    : [{ rule: systemRule("read"), ids: systems }];
}

/** The entity behind a change, as it is now or, once deleted, as it last was. */
export function entityOfChange(
  changed: EntityChanged | undefined,
): EntityReadArgs | undefined {
  const state = changed?.next ?? changed?.prev;
  return changed && state
    ? { kind: changed.kind, id: changed.id, state, deleted: changed.next === null }
    : undefined;
}

/**
 * The entity an event is about, when only its payload is known (a stored event,
 * the end of a dwell). Undefined for a trigger without one, and when the entity
 * is gone.
 */
export async function entityOfPayload({
  deps,
  trigger,
  payload,
}: {
  deps: Pick<DispatchDeps, "entityResolverFor">;
  trigger: RegisteredTrigger | undefined;
  payload: Record<string, unknown>;
}): Promise<EntityReadArgs | undefined> {
  const kind = trigger?.entityKind ?? trigger?.outcome?.entityKind;
  if (kind === undefined) return;
  const id = await trigger?.contextKey?.({ payload });
  if (!id) return;
  const states = await deps.entityResolverFor?.(kind)?.([id]);
  const state = states?.[id];
  return state && { kind, id, state, deleted: false };
}

/** The rules a trigger's source asks for that the service account does not hold. */
export function missingRuleProblems({
  trigger,
  runAsAccess,
}: {
  trigger: RegisteredTrigger | undefined;
  runAsAccess: RunAsAccess;
}): string[] {
  return (trigger?.requiredAccessRules ?? [])
    .filter((rule) => !runAsAccess.holdsRule({ rule: rule.qualifiedId }))
    .map(
      (rule) =>
        `The service account "${runAsAccess.principal.name}" needs the access rule ${rule.qualifiedId} to receive this event.`,
    );
}

/**
 * Why the service account may not receive an event (empty: it may). `entity` is
 * the entity the event is about, when there is one: it says itself what reading
 * it needs.
 */
export async function eventReadProblems({
  deps,
  trigger,
  payload,
  entity,
  runAsAccess,
}: {
  deps: Pick<DispatchDeps, "entityReadRequirements">;
  trigger: RegisteredTrigger | undefined;
  payload: Record<string, unknown>;
  entity: EntityReadArgs | undefined;
  runAsAccess: RunAsAccess | undefined;
}): Promise<string[]> {
  const requires = [...triggerReadRequirements({ trigger, payload })];
  if (entity) requires.push(...(deps.entityReadRequirements?.(entity) ?? []));
  if (requires.length === 0 && !trigger?.requiredAccessRules?.length) return [];
  const problems = await runAsProblems({ runAsAccess, requires });
  if (!runAsAccess) return problems;
  return [
    ...missingRuleProblems({ trigger, runAsAccess }),
    ...problems,
  ];
}

export function isPayloadRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

/** What the service account sees of an event it may receive (`visiblePayload`). */
export async function visiblePayloadOf({
  trigger,
  payload,
  runAsAccess,
}: {
  trigger: RegisteredTrigger | undefined;
  payload: Record<string, unknown>;
  runAsAccess: RunAsAccess | undefined;
}): Promise<Record<string, unknown>> {
  if (!trigger?.visiblePayload || !runAsAccess) return payload;
  const visible = await trigger.visiblePayload({ payload, runAsAccess });
  if (!isPayloadRecord(visible)) {
    throw new TypeError(
      `Trigger ${trigger.qualifiedId}: visiblePayload must return an object`,
    );
  }
  return visible;
}
