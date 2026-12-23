import { resolveRoute } from "@checkstack/common";
import { extensionScope } from "@checkstack/frontend-api";
import {
  AUTOMATION_STORY_NAMESPACE,
  AutomationApi,
  automationRoutes,
  parseAutomationRunLinkId,
  pluginMetadata,
} from "@checkstack/automation-common";
import { defineStoryLinkResolver, hideUnavailableTarget, storyLinkKey } from "@checkstack/problems-common";

function automationIdOf(link: { kindId: string; resourceId: string }): string | null {
  return link.kindId === "run"
    ? (parseAutomationRunLinkId({ resourceId: link.resourceId })?.automationId ?? null)
    : link.resourceId;
}

/**
 * Resolves the "automation" story links: an automation (`kindId: "automation"`)
 * and one run of it (`"run"`, resource id `<automationId>:<runId>`). An
 * automation that was deleted, or that the caller may not read, resolves to
 * null and the link is hidden. One read per distinct automation.
 */
export const automationStoryLinkResolver = defineStoryLinkResolver({
  scope: extensionScope({ plugin: pluginMetadata }),
  namespace: AUTOMATION_STORY_NAMESPACE,
  resolve: async ({ links, client }) => {
    const api = client(AutomationApi);
    const ids = [...new Set(links.flatMap((link) => automationIdOf(link) ?? []))];
    const names = new Map<string, string | null>(
      await Promise.all(
        ids.map(async (id) => {
          const automation = await api.getAutomation.call({ id }).catch(hideUnavailableTarget);
          return [id, automation?.name ?? null] as const;
        }),
      ),
    );
    return Object.fromEntries(
      links.map((link) => {
        const automationId = automationIdOf(link);
        const name = automationId ? names.get(automationId) : null;
        if (!automationId || !name) return [storyLinkKey(link), null] as const;
        if (link.kindId === "run") {
          const parsed = parseAutomationRunLinkId({ resourceId: link.resourceId });
          return [
            storyLinkKey(link),
            {
              name: `Run of ${name}`,
              href: resolveRoute(automationRoutes.routes.runDetail, {
                automationId,
                runId: parsed!.runId,
              }),
            },
          ] as const;
        }
        return [
          storyLinkKey(link),
          { name, href: resolveRoute(automationRoutes.routes.edit, { automationId }) },
        ] as const;
      }),
    );
  },
});
