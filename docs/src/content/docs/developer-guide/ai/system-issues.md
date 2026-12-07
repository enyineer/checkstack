---
title: The system.issues tool
description: How the system.issues AI tool is served by triage.getIssues, what it returns, and how a plugin contributes the issues it reports.
---

`system.issues` is the single "what is wrong right now" read tool. In ONE call it returns every current problem across all systems - failing health checks (one issue per failing check and environment), breaching or at-risk SLOs, active anomalies, open incidents, active maintenances, dependency problems, log/metric/trace spikes and failed automation runs - grouped by system, worst first. The model is told to reach for it FIRST whenever asked whether there are issues, what is down, or for an overall health overview, before any per-domain tool.

## Where it comes from

The tool is the AI projection of the triage contract procedure `triage.getIssues`: its `meta.ai` sets `name: "system.issues"` and `core: true`, so the contract-tools projection registers it under the familiar name and offers it to chat and MCP agents without discovery. Home, the system-page banner and the navigation badges read the same procedure, so the agent and the UI always agree.

ai-backend no longer builds this tool. The aggregation, the per-source gate and the contributor contract live in the triage plugin; see [Triage](/checkstack/developer-guide/backend/triage/) for the full platform contract.

## Input and result

```ts
// triage.getIssues input (all optional)
{
  scope?: "starred" | "teams" | "all";
  systemId?: string;
  systemIds?: string[];          // system UUIDs, at most 500; ignores scope
  environmentId?: string | null; // only this environment plus env-less issues
  includeSnoozed?: boolean;
  includeAcknowledged?: boolean; // default true
}
```

The full result is `{ groups, healthy, totals, snoozed, scope, availableScopes, checkedSources, inaccessibleSources, failedSources, generatedAt }`, where each group is one system with its issues, acknowledgement and downstream systems. For the model, `projectIssuesForModel` (in `@checkstack/triage-common`) trims it to the systems, their issues (severity, kind, title, detail, since, folded counts), the acknowledgement and the source lists, and drops links, access rules and fingerprints.

`inaccessibleSources` lists sources the caller may not read (they were not checked and must not be reported as clear) and `failedSources` lists sources that errored. The tool description instructs the model to tell the operator about both.

## Access

The procedure requires `triage.issues.read` (a default rule). Each source is then gated separately and centrally by triage: a caller holding the source's global read rule, or a service caller, sees every system it reports; a user or application without it sees only the systems (or streams, objectives, incidents) its team grants allow; anyone else sees nothing from that source. This is handler-enforced authorization, pinned by the behavioural tests in `core/triage-backend/src/gate.test.ts` and documented in the procedure's `accessNote`.

## Contributing issues

Register a `TriageIssueSource` through `triageIssuesExtensionPoint` from `@checkstack/triage-backend`:

```ts
import { triageIssuesExtensionPoint } from "@checkstack/triage-backend";

env.getExtensionPoint(triageIssuesExtensionPoint).contribute(
  {
    sourceId: "incident",
    kind: "incident",
    accessRule: incidentAccess.incident.read,
    readAll: async () =>
      deriveIncidentTriageDrafts({
        incidentsBySystem: await service.listOpenIncidentsBySystem(),
      }),
  },
  pluginMetadata,
);
```

`readAll` returns drafts for ALL systems from shared, durable storage; triage caches the result on the shared cache and applies the gate. Keep the pure mapping from domain rows to drafts next to the source and unit-test it. Reuse the dashboard signal deriver from your `*-common` package where one exists, so the dashboard and the tool name a problem the same way.

## Deprecated: systemSignalsExtensionPoint

ai-backend's `systemSignalsExtensionPoint`, `SystemSignalsContributor` and `createGatedSystemSignalsContributor` are deprecated. The triage plugin still registers the extension point and adapts each legacy contributor (one issue per signal), so third-party contributors keep working, but every built-in plugin now contributes a `TriageIssueSource`. Migrate by returning global drafts from `readAll` instead of per-principal signal maps: the gate is no longer your job.
