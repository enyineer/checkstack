import type { AiGuidanceSection } from "@checkstack/ai-backend-api";

/**
 * The embed widget playbook. Discover -> read -> configure, so an agent can do
 * everything the Embeds settings page and a host surface can do
 * (`.claude/rules/ai-parity.md`).
 */

/** The tools whose availability makes this playbook relevant. */
export const EMBED_WIDGET_TOOLS = [
  "embed.listWidgetTypes",
  "embed.setSurfaces",
];

const EMBED_WIDGET_INSTRUCTION = [
  "Embed widgets are what a host surface (the tab or the status card of a Backstage component, or the home page) shows from Checkstack, as data the host renders.",
  "Discover them with {{tool:embed.listWidgetTypes}}; see a surface's widgets for one entity with {{tool:embed.listWidgets}}; read one widget's data for the viewer with {{tool:embed.resolveWidgetData}}; configure which widgets a surface shows with {{tool:embed.setSurfaces}}.",
  "A widget surfaces only the systems the viewer may read; a viewer who may read none is denied, never shown an empty widget. The saved dashboards widget belongs to no system and lists the dashboards the viewer may read.",
  "Home-surface widgets with instance scope (fleet health, systems, problems, anomalies, incidents, maintenance, SLO budgets) cover every system the viewer may read; pass the optional filter (a group id, or mineOnly) to narrow them. They never show more than the viewer may read: every widget is read as the viewer, so a record Checkstack's own UI hides from them (a team-private incident, a problem kind they may not read) is hidden here too. The instance widgets also honor the request's environment name when the instance has an environment of that name.",
].join("\n");

/** Guidance sections the embed platform contributes. */
export function buildEmbedGuidance(): AiGuidanceSection[] {
  return [
    {
      id: "widgets",
      label: "Embeds",
      body: EMBED_WIDGET_INSTRUCTION,
      tools: EMBED_WIDGET_TOOLS,
    },
  ];
}
