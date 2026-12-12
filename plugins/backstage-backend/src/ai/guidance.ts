import type { AiGuidanceSection } from "@checkstack/ai-backend";

/**
 * The Backstage linking playbook: review -> reject/accept, so an agent can do
 * everything the Backstage links settings page can do
 * (`.claude/rules/ai-parity.md`).
 */

/** The tools whose availability makes this playbook relevant. */
export const BACKSTAGE_LINK_TOOLS = [
  "backstage.listLinkReview",
  "backstage.rejectEntityLink",
];

const BACKSTAGE_LINK_INSTRUCTION = [
  "A Backstage component links to a Checkstack system by an annotation, an import, or a name suggestion.",
  "Review the links with {{tool:backstage.listLinkReview}} (scoped to the systems the caller can read); reject an unwanted annotation claim with {{tool:backstage.rejectEntityLink}} (persisted, so it does not re-appear); restore it, or accept a suggestion, with the sibling tools.",
].join("\n");

/** The tools whose availability makes the import playbook relevant. */
export const BACKSTAGE_IMPORT_TOOLS = [
  "gitops.listProviderTypes",
  "gitops.createProvider",
  "gitops.triggerSync",
];

const BACKSTAGE_IMPORT_INSTRUCTION = [
  "To import systems from a Backstage catalog, create a provider of type `backstage` with {{tool:gitops.createProvider}} (read its fields first with {{tool:gitops.listProviderTypes}}): the Backstage URL, a read-only catalog service-account token, and the namespace/kind allow-list.",
  "Only entities annotated `checkstack.dev/import: \"true\"` inside the allow-list create systems. Checkstack owns each system, records the link as provenance, and orphans a system whose entity disappears, exactly like a GitHub or GitLab provider. Run a sync at once with {{tool:gitops.triggerSync}}.",
].join("\n");

/** Guidance sections the Backstage plugin contributes. */
export function buildBackstageGuidance(): AiGuidanceSection[] {
  return [
    {
      id: "links",
      title: "Links",
      body: BACKSTAGE_LINK_INSTRUCTION,
      tools: BACKSTAGE_LINK_TOOLS,
    },
    {
      id: "import",
      title: "Import from Backstage",
      body: BACKSTAGE_IMPORT_INSTRUCTION,
      tools: BACKSTAGE_IMPORT_TOOLS,
    },
  ];
}
