import type { AiGuidanceSection } from "@checkstack/ai-backend-api";

/**
 * How to build a good status page: the discover -> draft -> propose -> publish
 * chain. Contributed through `aiGuidanceExtensionPoint`, so it reaches the chat
 * / headless prompt and the MCP instructions only for principals who can use
 * the status page builder tools.
 */
export const STATUS_PAGE_BUILDING_INSTRUCTION =
  "To build or change a status page, discover first, then draft, then propose, " +
  "then publish. " +
  "1) Discover: call {{tool:statuspage.listWidgetTypes}} for the widget types " +
  "this instance has. Each comes with its configSchema, defaults, a complete " +
  "exampleConfig and resourceFields naming the config fields that need real " +
  "ids and their resource type. Look the ids up: catalog.system ids with " +
  "{{tool:catalog.listSystems}}, catalog.group ids with " +
  "{{tool:catalog.listGroups}}, environment ids with " +
  "{{tool:catalog.listEnvironments}}. Never invent an id and never leave a " +
  "<type id> placeholder from an example in a draft. To change a page, find it " +
  "with {{tool:statuspage.listStatusPages}} and read it with " +
  "{{tool:statuspage.getStatusPage}}. " +
  "2) Draft a page a visitor understands at a glance: a banner first (the " +
  "overall status), then the systems people depend on (system health rows or " +
  "group status for a whole group, with a public label instead of an internal " +
  "name such as pay-svc-prod-3), then uptime bars for the most important " +
  "systems, then the active incidents and the scheduled maintenance, and last " +
  "content such as headings, text and links. Show only public-facing systems: " +
  "everything a widget binds becomes visible to the page's audience once it is " +
  "published. Give every block a short unique id (for example \"banner\", " +
  "\"health-api\") and set only the config fields its configSchema has. " +
  "3) Propose with {{tool:statuspage.propose}}, passing the whole draft (for an " +
  "edit: statusPageId and the complete new draftLayout, keeping the ids of the " +
  "blocks you did not change). It validates every block against the live widget " +
  "registry and returns every problem at once, each with its path and a fix; " +
  "fix them all and propose again. The operator confirms a summary and, for an " +
  "edit, a before and after diff. " +
  "4) Publish: a new page starts unpublished and a layout edit only changes the " +
  "draft. Visitors see it only after {{tool:statuspage.publishStatusPage}}, " +
  "which needs the separate publish permission and read access to everything " +
  "the page shows; offer it to the operator rather than publishing on your own. " +
  "Common mistakes: an incidents or maintenance block with no systems or groups " +
  "(it shows nothing), a system the operator cannot manage (the edit is " +
  "refused: a page needs the Editor role on every system it shows), and a slug " +
  "that another page already uses.";

/** The tools whose availability makes the status page playbook relevant. */
export const STATUS_PAGE_BUILDING_TOOLS = [
  "statuspage.propose",
  "statuspage.listWidgetTypes",
];

/** Guidance sections the status page plugin contributes. */
export function buildStatusPageGuidance(): AiGuidanceSection[] {
  return [
    {
      id: "pages",
      label: "Building status pages",
      body: STATUS_PAGE_BUILDING_INSTRUCTION,
      tools: STATUS_PAGE_BUILDING_TOOLS,
    },
  ];
}
