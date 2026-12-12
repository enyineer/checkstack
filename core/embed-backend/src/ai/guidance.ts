import type { AiGuidanceSection } from "@checkstack/ai-backend";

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
  "Embed widgets are what a host surface (a Backstage entity tab, an entity status card, or the home page) shows from Checkstack, as data the host renders.",
  "Discover them with {{tool:embed.listWidgetTypes}}; see a surface's widgets for one entity with {{tool:embed.listWidgets}}; read one widget's data for the viewer with {{tool:embed.resolveWidgetData}}; configure which widgets a surface shows with {{tool:embed.setSurfaces}}.",
  "A widget surfaces only the systems the viewer may read; a viewer who may read none is denied, never shown an empty widget.",
].join("\n");

/** Guidance sections the embed platform contributes. */
export function buildEmbedGuidance(): AiGuidanceSection[] {
  return [
    {
      id: "widgets",
      title: "Embeds",
      body: EMBED_WIDGET_INSTRUCTION,
      tools: EMBED_WIDGET_TOOLS,
    },
  ];
}
