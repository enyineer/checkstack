import { resolveRoute } from "@checkstack/common";
import { integrationRoutes } from "@checkstack/integration-common";
import type {
  AutomationTemplate,
  AutomationTemplateInfo,
  AutomationTemplateRequirement,
  AutomationTemplateRequirementKind,
} from "@checkstack/automation-common";
import type { ActionRegistry } from "./action-registry";
import type { TriggerRegistry } from "./trigger-registry";
import { collectActionIds } from "./validate-templates";

/** A requirement before it is checked against the instance. */
export interface TemplateNeed {
  kind: AutomationTemplateRequirementKind;
  /** For `connection`: the qualified integration provider id. */
  id: string;
}

/**
 * Derive what a template needs from its definition and the live registries:
 * every trigger and action that declares a `connectionProviderId` needs a
 * connection of that provider. Contributors never hand-write requirements, so
 * the list cannot drift from what the actions actually use.
 */
export function deriveTemplateNeeds({
  template,
  triggerRegistry,
  actionRegistry,
}: {
  template: AutomationTemplate;
  triggerRegistry: Pick<TriggerRegistry, "getTrigger">;
  actionRegistry: Pick<ActionRegistry, "getAction">;
}): TemplateNeed[] {
  const providerIds = new Set<string>();
  for (const trigger of template.definition.triggers) {
    const providerId = triggerRegistry.getTrigger(trigger.event)?.connectionProviderId;
    if (providerId) providerIds.add(providerId);
  }
  const actionIds: string[] = [];
  collectActionIds(template.definition.actions, actionIds);
  for (const actionId of actionIds) {
    const providerId = actionRegistry.getAction(actionId)?.connectionProviderId;
    if (providerId) providerIds.add(providerId);
  }
  return [...providerIds]
    .toSorted()
    .map((id) => ({ kind: "connection" as const, id }));
}

/**
 * What the instance has, read through the integration plugin. Both reads may
 * fail (integration plugin absent, transient error); a failure degrades to
 * "not satisfied" / "unknown name", never an error for the whole list.
 */
export interface ConnectionDirectory {
  /** Display names of the registered providers, by qualified id. */
  providerNames(): Promise<Map<string, string>>;
  /** Whether at least one connection of the provider exists. */
  hasConnection(providerId: string): Promise<boolean>;
}

async function settle<T>(read: () => Promise<T>, fallback: T): Promise<T> {
  try {
    return await read();
  } catch {
    return fallback;
  }
}

/** Last segment of a qualified id as a readable fallback label ("jira"). */
function fallbackProviderName(providerId: string): string {
  const local = providerId.split(".").at(-1) ?? providerId;
  return local.charAt(0).toUpperCase() + local.slice(1).replaceAll(/[-_]/g, " ");
}

/**
 * Check every template's derived needs against the instance and return the
 * gallery / AI view: each template with its `requirements` and `ready` flag,
 * ready-to-use templates first (the contributed order is kept within each
 * group). Each distinct provider is looked up once per call.
 */
export async function resolveTemplateInfos({
  templates,
  needsOf,
  directory,
}: {
  templates: AutomationTemplate[];
  needsOf: (template: AutomationTemplate) => TemplateNeed[];
  directory: ConnectionDirectory;
}): Promise<AutomationTemplateInfo[]> {
  const needs = new Map(templates.map((t) => [t.id, needsOf(t)]));
  const providerIds = new Set(
    [...needs.values()].flat().map((need) => need.id),
  );
  if (providerIds.size === 0) {
    return templates.map((template) => ({ ...template, requirements: [], ready: true }));
  }

  const names = await settle(() => directory.providerNames(), new Map<string, string>());
  const available = new Map(
    await Promise.all(
      [...providerIds].map(
        async (id) =>
          [id, await settle(() => directory.hasConnection(id), false)] as const,
      ),
    ),
  );

  const infos = templates.map((template): AutomationTemplateInfo => {
    const requirements = (needs.get(template.id) ?? []).map(
      (need): AutomationTemplateRequirement => ({
        kind: need.kind,
        id: need.id,
        label: `${names.get(need.id) ?? fallbackProviderName(need.id)} connection`,
        satisfied: available.get(need.id) ?? false,
        setupPath: resolveRoute(integrationRoutes.routes.connections, {
          providerId: need.id,
        }),
      }),
    );
    return {
      ...template,
      requirements,
      ready: requirements.every((requirement) => requirement.satisfied),
    };
  });
  return [...infos.filter((i) => i.ready), ...infos.filter((i) => !i.ready)];
}

