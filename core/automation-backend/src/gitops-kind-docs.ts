import type { KindDocs } from "@checkstack/gitops-common";

/**
 * Self-documentation of the `Automation` kind (validated against the schema in
 * tests). Kept apart from `gitops-docs.ts`, which documents the per-trigger and
 * per-action config variants.
 */
export const automationKindDocs: KindDocs = {
  summary:
    "An automation: when something happens (a trigger) and conditions hold, run a sequence of actions.",
  description: [
    "An **Automation** reacts to events, schedules and state changes. `spec` is the automation definition: `triggers` start a run, `conditions` gate it, `actions` are what it does, and `mode` decides what happens when a trigger fires during a run.",
    "The display name is `metadata.title` (falling back to `metadata.name`). `spec.name` is required by the definition schema; set it to the same text.",
    "Two `metadata.labels` carry meaning: `group` files the automation under a group in the UI, and `run-as` names the service account the automation runs as.",
    "Triggers, conditions and actions are plugins. The triggers and actions available on this instance, and the config each accepts, are listed in the *Variants* of `triggers[].config` and `actions[].config`. Action ids are namespaced (`plugin.action`).",
  ].join("\n\n"),
  whenToUse:
    "Declare an Automation for anything that should happen on its own: notify a channel on an incident, open a ticket when a system degrades, run a script every night.",
  examples: [
    {
      title: "Log and notify when an incident is created",
      description:
        "A grouped automation that only runs during working hours, with a trigger, a condition and a log action.",
      yaml: `apiVersion: checkstack.io/v1alpha1
kind: Automation
metadata:
  name: incident-log
  title: Log new incidents
  description: Writes a log line for each new incident during working hours.
  labels:
    group: incidents
spec:
  name: Log new incidents
  triggers:
    - id: created
      event: incident.created
  conditions:
    - time:
        after: "08:00"
        before: "18:00"
        weekday: [1, 2, 3, 4, 5]
        timezone: Europe/Berlin
  actions:
    - id: log
      action: automation.log
      config:
        message: "New incident created"
  mode: single
  concurrency_scope: automation
  max_runs: 10
`,
    },
  ],
  minimalExample: `apiVersion: checkstack.io/v1alpha1
kind: Automation
metadata:
  name: incident-log
spec:
  name: incident-log
  triggers:
    - event: incident.created
  actions:
    - action: automation.log
      config:
        message: "New incident created"
`,
  secrets:
    "Secret references (`${{ secrets.NAME }}`) work in action configs whose field is marked secret; they are rejected in metadata.",
  onApply: {
    create:
      "Creates the automation, enabled, marked as managed by GitOps. It is not editable in the UI while the manifest manages it.",
    update:
      "Replaces the definition (triggers, conditions, actions, mode) in place; the automation keeps its id and run history.",
    delete:
      "Deleting the manifest orphans the automation (or deletes it with deletion policy `auto`). Only automations managed by GitOps are ever deleted this way.",
  },
  notes: [
    "`spec.name` is required by the definition schema; keep it equal to the title.",
    "At least one trigger is required. `conditions` and `actions` default to empty lists.",
  ],
};
