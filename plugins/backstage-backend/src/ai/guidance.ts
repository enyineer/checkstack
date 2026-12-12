import type { AiGuidanceSection } from "@checkstack/ai-backend";

/**
 * The Backstage playbook: the link review (reject/accept) and the catalog
 * import, so an agent can do everything the Backstage links settings page and
 * the GitOps import can do (`.claude/rules/ai-parity.md`).
 *
 * The two playbooks share one guidance section: the MCP instructions only index
 * a section's id and title (the body is served on demand by `ai_getGuidance`),
 * and the instructions are close to their 4096-character cap, so a second
 * indexed section would push them over. Widening this section's tools keeps the
 * index the same size.
 */

/** The tools whose availability makes this playbook relevant. */
export const BACKSTAGE_LINK_TOOLS = [
  "backstage.listLinkReview",
  "backstage.rejectEntityLink",
  "gitops.createProvider",
];

const BACKSTAGE_LINK_INSTRUCTION = [
  "A Backstage component links to a Checkstack system by an annotation, an import, or a name suggestion.",
  "Review the links with {{tool:backstage.listLinkReview}} (scoped to the systems the caller can read); reject an unwanted annotation claim with {{tool:backstage.rejectEntityLink}} (persisted, so it does not re-appear); restore it, or accept a suggestion, with the sibling tools.",
].join("\n");

const BACKSTAGE_IMPORT_INSTRUCTION = [
  "To import systems from a Backstage catalog, create a GitOps provider of type `backstage` with {{tool:gitops.createProvider}} (read its fields first with {{tool:gitops.listProviderTypes}}): the Backstage URL, a read-only catalog service-account token, and the namespace/kind allow-list.",
  "Only entities annotated `checkstack.dev/import: \"true\"` inside the allow-list create systems. Checkstack owns each system, records the link as provenance, and orphans a system whose entity disappears, exactly like a GitHub or GitLab provider. Run a sync at once with {{tool:gitops.triggerSync}}.",
].join("\n");

/** Guidance sections the Backstage plugin contributes. */
export function buildBackstageGuidance(): AiGuidanceSection[] {
  return [
    {
      id: "links",
      title: "Links",
      body: `${BACKSTAGE_LINK_INSTRUCTION}\n\n${BACKSTAGE_IMPORT_INSTRUCTION}`,
      tools: BACKSTAGE_LINK_TOOLS,
    },
  ];
}
