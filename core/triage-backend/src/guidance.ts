import type { AiGuidanceSection } from "@checkstack/ai-backend-api";

/**
 * How an agent should triage: start with the aggregated read, report what it
 * could not check, and only acknowledge or snooze when asked.
 */
export function buildTriageGuidance(): AiGuidanceSection[] {
  return [
    {
      id: "triage",
      label: "Triage: what needs attention",
      body: [
        "Start every \"is anything wrong?\" question with {{tool:system.issues}}. It returns every current problem grouped by system, worst first: one issue per failing health check, open incidents (with the check failures they explain folded in), SLOs, anomalies, maintenances, dependency problems, log/metric/trace spikes and failed automation runs.",
        "Report the systems in the order returned and say which ones someone already acknowledged. If `inaccessibleSources` or `failedSources` is not empty, say those sources could not be checked; never call a system healthy because a source you could not read is silent.",
        "Pass `systemIds` (UUIDs from {{tool:catalog.listSystems}}) to look at specific systems; a system name matches nothing.",
        "Only acknowledge ({{tool:triage.acknowledgeSystem}}) when the operator asks: it is shared, shows everyone that someone is on it, needs the operate level (Acknowledge problems) and read access to the system, and does not silence notifications. Snoozing ({{tool:triage.snoozeSystem}}) is personal and only hides the system from the operator's own Home.",
        "For a personal to-do list (maintenance starting soon, incidents waiting for an update, failed automation runs) use {{tool:triage.getMyTasks}}.",
      ].join("\n\n"),
      tools: [
        "system.issues",
        "triage.acknowledgeSystem",
        "triage.snoozeSystem",
        "triage.getMyTasks",
      ],
    },
  ];
}
