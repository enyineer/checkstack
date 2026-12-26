import type { AiGuidanceSection } from "@checkstack/ai-backend-api";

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
  "backstage.listImportProviders",
  "backstage.previewImport",
  "backstage.previewTeamSync",
  "backstage.applyTeamSync",
  "backstage.previewIdentityMapping",
  "backstage.confirmIdentityMapping",
];

const BACKSTAGE_LINK_INSTRUCTION = [
  "A Backstage component links to a Checkstack system by an annotation, an import, or a name suggestion.",
  "Review the links with {{tool:backstage.listLinkReview}} (scoped to the systems the caller can read); reject an unwanted annotation claim with {{tool:backstage.rejectEntityLink}} (persisted, so it does not re-appear); restore it, or accept a suggestion, with the sibling tools.",
].join("\n");

const BACKSTAGE_IMPORT_INSTRUCTION = [
  "To import systems from a Backstage catalog, create a GitOps provider of type `backstage.import` with {{tool:gitops.createProvider}} (read its fields first with {{tool:gitops.listProviderTypes}}): the Backstage URL, a read-only catalog service-account token, and the namespace/kind allow-list.",
  "Only entities annotated `checkstack.dev/import: \"true\"` inside the allow-list create systems. Checkstack owns each system, records the link as provenance, and orphans a system whose entity disappears, exactly like a GitHub or GitLab provider. Run a sync at once with {{tool:gitops.triggerSync}}.",
].join("\n");

const BACKSTAGE_SETUP_INSTRUCTION = [
  "List the Backstage import providers with {{tool:backstage.listImportProviders}} (id, name and catalog URL), then preview what a sync would do with {{tool:backstage.previewImport}} (new systems, changed ones, how many stay as they are, and the ones no longer in Backstage, with a deep link per entity); it writes nothing. An imported system's display name is the entity's title (else its name); the stable folded key is separate.",
  "The team sync creates one Checkstack team per Backstage owner group: preview the plan with {{tool:backstage.previewTeamSync}} (each entry names how its team was chosen and lists the members with no Checkstack account) and apply it with {{tool:backstage.applyTeamSync}}, passing the `previewId` of that preview. When the teams changed in between, the apply is refused: preview again and show the new plan before you apply. It never removes a member a person added by hand, and every apply is audited.",
  "Map Backstage users to Checkstack accounts with {{tool:backstage.previewIdentityMapping}}: pass method `directory` for a directory key (a Backstage annotation and a Checkstack sign-in provider's account id) or `same-idp` when both sides share the sign-in provider. Every match names the Checkstack account (name and email): show them to the person before you confirm. A value shared by several people never links. Confirm the matches with {{tool:backstage.confirmIdentityMapping}}; each becomes an admin-mapped (vouched) link, not proof by the person.",
].join("\n");

/** Guidance sections the Backstage plugin contributes. */
export function buildBackstageGuidance(): AiGuidanceSection[] {
  return [
    {
      id: "links",
      label: "Links",
      body: `${BACKSTAGE_LINK_INSTRUCTION}\n\n${BACKSTAGE_IMPORT_INSTRUCTION}\n\n${BACKSTAGE_SETUP_INSTRUCTION}`,
      tools: BACKSTAGE_LINK_TOOLS,
    },
  ];
}
