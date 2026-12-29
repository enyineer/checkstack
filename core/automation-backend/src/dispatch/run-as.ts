/**
 * What a run may see: everything an event or the live state tells an
 * automation passes the read access of its service account first, the same
 * access its actions are held to. A payload is stored with the run and shown to
 * everybody who can open the automation, so it is checked before a run exists.
 */
import type {
  RegisteredTrigger,
  RunAsAccess,
  RunAsRequirement,
  RunAsRule,
} from "@checkstack/automation-backend-api";
import { runAsProblems } from "@checkstack/automation-backend-api";
import {
  extractEntityRefsFromJsonSchema,
  RUN_SUBJECT_KINDS,
  type EntityChanged,
} from "@checkstack/automation-common";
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

/** The health ids whose system the service account may read. Fails closed. */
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

/**
 * Why the service account may not receive an event (empty: it may). `changed`
 * is the entity change behind the event, when there is one: the entity then
 * says itself what reading it needs.
 */
export async function eventReadProblems({
  deps,
  trigger,
  payload,
  changed,
  runAsAccess,
}: {
  deps: Pick<DispatchDeps, "entityReadRequirements">;
  trigger: RegisteredTrigger | undefined;
  payload: Record<string, unknown>;
  changed?: EntityChanged;
  runAsAccess: RunAsAccess | undefined;
}): Promise<string[]> {
  const requires = [...triggerReadRequirements({ trigger, payload })];
  const state = changed?.next ?? changed?.prev;
  if (changed && state) {
    requires.push(
      ...(deps.entityReadRequirements?.({
        kind: changed.kind,
        id: changed.id,
        state,
        deleted: changed.next === null,
      }) ?? []),
    );
  }
  const rules = trigger?.requiredAccessRules ?? [];
  if (requires.length === 0 && rules.length === 0) return [];
  const problems = await runAsProblems({ runAsAccess, requires });
  if (!runAsAccess) return problems;
  return [
    ...rules
      .filter((rule) => !runAsAccess.holdsRule({ rule: rule.qualifiedId }))
      .map(
        (rule) =>
          `The service account "${runAsAccess.principal.name}" needs the access rule ${rule.qualifiedId} to receive this event.`,
      ),
    ...problems,
  ];
}
