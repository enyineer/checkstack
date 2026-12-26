import type { AiGuidanceSection } from "@checkstack/ai-backend-api";

/**
 * How to investigate ONE system: the system hub read chain. Contributed
 * through `aiGuidanceExtensionPoint`, so it is in the prompt / MCP instructions
 * only for principals who can use the hub reads.
 */
export const INVESTIGATING_A_SYSTEM_INSTRUCTION =
  "To find out what is going on with one system, start broad and then drill " +
  "in. 1) Resolve the system id with {{tool:catalog.listSystems}} (pass the " +
  "name as query). 2) Call {{tool:catalog.getSystemSituation}}: it returns in " +
  "one call the rolled-up status and since when, the status per environment, " +
  "the failing checks, SLOs and anomalies (with the locations they fail from " +
  "and the last result), the linked open incidents (with their INC " +
  "reference) and maintenance windows, and the reach: dependent systems and " +
  "status page components. 3) Call {{tool:catalog.getSystemActivity}} to see " +
  "what changed before it broke: status changes, incidents, maintenance, " +
  "automation runs, GitOps syncs and health check edits, newest first. " +
  "4) Only then drill into the owning plugin for detail, for example " +
  "{{tool:healthcheck.getSystemHealthOverview}} for check history or " +
  "{{tool:incident.get}} for an incident timeline. " +
  "Read the coverage field of both answers: a source listed in " +
  "inaccessibleSources was not checked because the operator may not read it, " +
  "and a source in failedSources could not be read right now. Never report " +
  "an all-clear for a source that is not in checkedSources. Downstream " +
  "systems the operator cannot see are only counted (hiddenDownstreamCount); " +
  "do not guess their names. For problems across ALL systems use " +
  "{{tool:system.issues}} instead.";

/** The tools whose availability makes the playbook relevant. */
export const INVESTIGATING_A_SYSTEM_TOOLS = [
  "catalog.getSystemSituation",
  "catalog.getSystemActivity",
];

/** Guidance sections the catalog plugin contributes. */
export function buildCatalogGuidance(): AiGuidanceSection[] {
  return [
    {
      id: "investigating-a-system",
      label: "Investigating one system",
      body: INVESTIGATING_A_SYSTEM_INSTRUCTION,
      tools: INVESTIGATING_A_SYSTEM_TOOLS,
    },
  ];
}
