---
title: "Automation templates"
description: "Contribute ready-made automations from the plugin that owns them, with derived requirements and a validation test."
---

Automation templates are ready-to-use example automations an operator can start from instead of facing a blank editor. The Templates tab of the Automations page (`/automations/templates`; the old `/automations/new` redirects there) lists them grouped by category, ready-to-use ones first, plus a "Blank automation" option. Selecting a template seeds the editor (`/automations/new/blank?template=<id>`); the operator still fills the placeholders, chooses a `runAs` service account and saves, so a template never creates anything on its own.

A template is a validated [`AutomationDefinition`](/checkstack/developer-guide/backend/automations/primitives/) plus presentation metadata. Plugins contribute templates through the `automationTemplateExtensionPoint`, exactly like triggers, actions and artifact types.

## What a template is for

> [!IMPORTANT]
> Templates are for automations Checkstack does not already do. For notifications, use notification subscriptions.

Checkstack already notifies people through notification subscriptions: health-state changes, the incident and maintenance lifecycle, anomalies, dependency cascades and satellite connectivity. A template that only sends a notification on one of those events duplicates a subscription, with a worse experience (a fixed recipient, no delivery preferences, no quiet hours). Before you add a template, check that no built-in behaviour already covers it: notification subscriptions, maintenance notification suppression, the built-in auto-incident behaviour.

A good template does something with an action: opens or resolves an incident, puts a system into maintenance, runs a health check, writes to the catalog or an external tool, or adds what only an automation can (an AI classification or summary). A notification is fine as one step of such a flow.

## Who owns a template

A template belongs to the plugin whose capability it is about:

- When the template's purpose is a domain action (open an incident, file a Jira ticket), the plugin that owns that action contributes it. "Open an incident when a system stays down" lives in `incident-backend`, the Jira ticket flows in `integration-jira-backend`.
- When the actions are only the automation platform's primitives (`automation.notify_user`, `automation.log`, `automation.ai_analyze`), the plugin that owns the trigger contributes it. "AI severity escalation" (an AI classification of a degraded system) lives in `healthcheck-backend`.
- `automation-backend` ships no templates. The platform never names a domain plugin's ids (see [dependency direction](/checkstack/developer-guide/architecture/dependency-direction/)).

A template may name ids of its own plugin, of the automation platform, and of any other plugin. Reference your own and the platform's ids through their definitions so a rename is a compile error. Name another plugin's ids as strings: you need no package dependency for that, and the backend withholds the template at boot on an instance without that plugin (see [startup validation](#startup-validation-no-silent-drift)).

## Defining and registering a template

Define each template with `defineAutomationTemplate` in its own file (by convention `src/automation-templates.ts`) and register the list in `register()`. The helper parses the template when the module loads, so a structural mistake (an unknown icon, a `{{ }}`-wrapped condition, a missing field) fails your tests with the template id in the message.

```ts
// src/automation-templates.ts
import {
  defineAutomationTemplate,
  qualifiedCapabilityId,
  type AutomationTemplateInput,
} from "@checkstack/automation-backend";
import { pluginMetadata } from "@checkstack/healthcheck-common";

// Another plugin's outcome, named by id: no package dependency needed.
const INCIDENT_RESOLVED = "incident.incident_resolved";

export const recheckAfterIncident = defineAutomationTemplate({
  id: "recheck-after-incident",
  name: "Re-check a system when its incident is resolved",
  description: "Runs a health check right away when an incident on the system is resolved.",
  category: "Health",
  icon: "RefreshCw", // any lucide icon name
  definition: {
    name: "Re-check a system when its incident is resolved",
    triggers: [
      // An outcome trigger: the target says which systems it is about.
      { event: INCIDENT_RESOLVED, target: { systems: ["REPLACE_SYSTEM"] } },
    ],
    actions: [
      {
        id: "recheck",
        action: qualifiedCapabilityId({ pluginMetadata, id: "run_now" }),
        config: {
          systemId: "REPLACE_SYSTEM",
          configurationId: "REPLACE_HEALTH_CHECK",
        },
      },
    ],
  },
});

export const healthCheckAutomationTemplates: AutomationTemplateInput[] = [
  recheckAfterIncident,
];
```

```ts
// src/index.ts, inside register(env)
const templates = env.getExtensionPoint(automationTemplateExtensionPoint);
for (const template of healthCheckAutomationTemplates) templates.register(template);
```

Supply an unqualified `id`; the registry qualifies it with your plugin id (`healthcheck.recheck-after-incident`) and stamps `ownerPluginId` for the attribution badge. A contributor may omit schema defaults (`enabled`, `continue_on_error`, `conditions`, `mode`); the registry normalizes the template on registration. Register in `register()` rather than `init()`: the extension point buffers, and the repository-wide test only sees registrations it can reach.

`automationPrimitiveIds` holds the qualified ids of the platform's own primitives: `log`, `notifyUser`, `aiAnalyze`, `cron` and `interval`.

### Prefer outcomes over events and filters

When an [outcome](/checkstack/user-guide/concepts/automations/) says what the template reacts to ("System becomes unhealthy", "Maintenance ends", "Error budget drops below X%"), use it instead of a raw event plus a `filter` on its payload. The outcome fires on the real edge only (an edit of a running maintenance window is not a new start), its `target` replaces a `contains('REPLACE_SYSTEM')` filter, and the editor shows it as a sentence. Leave a raw event for what no outcome covers, such as a Jira issue change.

- Give every outcome trigger a `target` with a placeholder the operator replaces, for example `{ groups: ["REPLACE_GROUP"] }` or `{ systems: ["REPLACE_SYSTEM"] }`. A target cannot be empty.
- An outcome condition reads a fixed target, not "the system this run is about". To skip only the system that changed when it is in maintenance, keep the per-system condition `!health.system.in_maintenance`; an outcome condition over the same group would also skip its neighbours.
- `wait_for_trigger` cannot wait for an outcome (validation rejects it). Wait for an outcome with `wait_until` on an outcome condition, or wait for a plain event such as `maintenance.updated`.

### Sensible defaults

A template is a first automation for many operators, so make it quiet and safe by default:

- Add a dwell (`for: { minutes: N }`) on health triggers so a short blip never acts.
- Use `mode: "single"` with `concurrency_scope: "context_key"` for flows that wait (`wait_for_trigger`, `wait_until`), so one system never stacks runs.
- Rate-limit a noisy trigger with `window: { count, minutes, refire: "once" }`.
- Skip systems in maintenance with the condition `!health.system.in_maintenance`.
- Reuse instead of duplicating: `dedupe_open_for_system: true` on `incident.create` keeps one open incident per system.
- Make sure the template cannot re-trigger itself: a template that writes the entity its trigger watches (a maintenance window, a catalog system) filters out its own write.

### Operator-fill placeholders

Fields the template cannot know (a system, a health check, a recipient, a connection, a project key) carry a `REPLACE_*` placeholder string, for example `REPLACE_SYSTEM` or `REPLACE_JIRA_CONNECTION`. A placeholder may also sit in an outcome target (`target: { groups: ["REPLACE_GROUP"] }`) or inside a filter, such as `trigger.payload.systemIds | contains('REPLACE_SYSTEM')`. The placeholder keeps the definition structurally valid. The editor flags every unfilled placeholder and blocks Save until the operator replaces it, and the AI assistant is told to replace them before proposing. Prefer a template value over a placeholder where one exists, for example `systemIds: ["{{ trigger.payload.systemId }}"]` instead of a fixed system.

### Moving a template

Template ids are not stored with an automation, but `?template=<id>` links and the assistant can name them. When a template moves to another plugin, its qualified id changes; list the old one in `legacyIds` so those links keep opening it:

```ts
defineAutomationTemplate({
  id: "ai-severity-escalation",
  legacyIds: ["automation.ai-severity-escalation"],
  // ...
});
```

Never reuse a legacy id for a different template. When you remove a template, its id simply stops resolving: a `?template=` link to it opens the blank editor.

## Requirements ("Needs")

A contributor never writes a template's requirements: the backend derives them from the definition. Every trigger and action that declares a `connectionProviderId` (Jira, Teams, Webex, the AI provider of `automation.ai_analyze`) adds a `connection` requirement for that provider. `listAutomationTemplates` checks each one against the instance and serves it with the template:

```ts
type AutomationTemplateRequirement = {
  kind: "connection";
  id: string;          // the qualified provider id, e.g. "integration-jira.jira"
  label: string;       // "Jira connection"
  satisfied: boolean;  // a connection of that provider exists
  setupPath?: string;  // resolveRoute(integrationRoutes.routes.connections, { providerId })
};
```

Each template also carries `ready` (every requirement satisfied). The gallery sorts ready templates first, shows "Needs: ..." on each card, and for an unmet requirement keeps the card openable with a note and a link to its setup page. The AI tools `listAutomationTemplates` and `getAutomationTemplate` return the same fields, so an agent prefers a ready template and tells the operator what an unready one still needs.

## Testing your templates

`validateTemplateContributions` (exported by `@checkstack/automation-backend`) runs the same normalization and validation the backend runs at boot, against the definitions you pass plus the platform's built-in triggers and actions. Pass exactly what your plugin registers:

```ts
import { describe, expect, it } from "bun:test";
import {
  collectOutcomeSpecs,
  validateTemplateContributions,
} from "@checkstack/automation-backend";
import { pluginMetadata } from "@checkstack/healthcheck-common";
import { healthCheckAutomationTemplates } from "./automation-templates";
import { registerHealthOutcomes } from "./automation-outcomes";
import {
  createHealthCheckActions,
  healthCheckTriggers,
  healthEntityTriggers,
} from "./automations";

describe("health-check automation templates", () => {
  it("every template validates", async () => {
    const result = await validateTemplateContributions({
      templates: healthCheckAutomationTemplates.map((template) => ({
        pluginId: pluginMetadata.pluginId,
        template,
      })),
      contributions: [
        {
          pluginId: pluginMetadata.pluginId,
          triggers: healthCheckTriggers,
          entityTriggers: healthEntityTriggers,
          // The outcomes this plugin registers, so a template using one is
          // validated instead of reported as unavailable.
          outcomes: collectOutcomeSpecs((outcomes) =>
            registerHealthOutcomes({ outcomes, deps: {} as never }),
          ),
          // Validation only reads the definitions; nothing executes.
          actions: createHealthCheckActions({
            service: {} as never,
            queueManager: {} as never,
            catalogClient: {} as never,
            emitHook: async () => {},
          }),
        },
      ],
    });
    expect(result.invalid).toEqual([]);
    // The incident outcome belongs to another plugin.
    expect(result.unavailable.map((u) => u.missing)).toEqual([
      ["incident.incident_resolved"],
    ]);
  });
});
```

A template that names another plugin's ids lands in `unavailable` in your own test, just like on an instance without that plugin. `scripts/automation-templates.test.ts` covers it: it loads every backend plugin of the repository, rebuilds the trigger and action registries from what they register, and fails when any contributed template is invalid or references a capability no plugin provides. It also fails when a package with a `src/automation-templates.ts` contributed nothing it could see. It runs each plugin's `init` and `afterPluginsReady` against a recording environment; an action registered behind code that needs real data (the health-check plugin reconciles its jobs first) is added there from its factory, in `unreachableActions`. Boot validation checks ids and config schemas, not what an expression means, so the same file also evaluates the filters and templates of templates whose behaviour hinges on an expression.

`scripts/automation-template-scenarios.test.ts` runs the templates end to end: each template's own definition, placeholders filled, goes through the real Stage-1 routing, Stage-2 dispatch (outcome gate, filter, window, dwell, conditions) and run engine, over the real outcome specs and an in-memory world, with stand-in actions that record what they were asked to do. Add a scenario for every template: one case it must act on and the near misses it must ignore (another system, a system in maintenance, a change that is not an edge).

```bash
bun run test scripts/automation-templates.test.ts scripts/automation-template-scenarios.test.ts
```

## Startup validation (no silent drift)

Because a template's `definition` references concrete trigger, action and artifact ids, the backend validates every registered template against the live registries once at startup (after all plugins are ready):

- **Capability not installed** - a referenced trigger or action belongs to a plugin that is not installed. The template is withheld and a `warn` is logged naming the missing capabilities. This is expected on instances without an optional plugin.
- **Interface drift** - every referenced capability is installed, but the definition no longer validates (a renamed or removed config field, a changed artifact-type id, a bad reference). The template is withheld and an `error` is logged with the exact issues.

Only templates that fully validate are served, so an operator can never start from a broken template. When you change an action, trigger, condition or artifact interface, update every template that references it in the same change; the tests above and the startup error tell you exactly what broke.
