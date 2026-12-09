# Automation UX for first-time users: research, audit, next steps

Scope: how comparable tools make building automations approachable, how Checkstack
compares today, what this change implements, and what is left, ranked.

## 1. Research summary

Method: public docs were fetched and paraphrased. Claims marked "unverified" could
not be confirmed from a fetched page and are not relied on.

| Tool | Patterns worth copying | Source |
| --- | --- | --- |
| Zapier | "Test trigger" pulls a real event and splits it into named fields later steps can use. Copilot drafts a Zap from plain language, connects data between steps, then prompts you to test and publish. | [Trigger and test](https://help.zapier.com/hc/en-us/articles/8496288690317-Trigger-and-test-your-Zap), [Copilot](https://help.zapier.com/hc/en-us/articles/23503999825421-Build-Zaps-faster-using-AI-powered-Copilot-Beta) |
| Make | Mapping panel lists data from earlier modules; picking an item inserts a labelled chip. Per-run execution inspector with each module's input and output bundles; AI explanation of an errored run. | [Mapping](https://help.make.com/mapping), [Scenario history](https://help.make.com/scenario-history) |
| n8n | Pin the output of a node so later test runs reuse it. "Debug in editor" copies a past execution's real data into the editor. Template library to import and finish. | [Data pinning](https://docs.n8n.io/data/data-pinning/), [Debug executions](https://docs.n8n.io/workflows/executions/debug/), [Templates](https://docs.n8n.io/workflows/templates/) |
| IFTTT | Discovery-first: search, categories, sample automations before building. | [Explore](https://ifttt.ai/explore) |
| Home Assistant | Visual editor with YAML always one click away; blueprints (fill a few fields, preview before import); "Run action" tests one step; traces show which trigger fired, each condition result and each action. | [Editor](https://www.home-assistant.io/docs/automation/editor/), [Blueprints](https://www.home-assistant.io/docs/automation/using_blueprints/), [Testing](https://www.home-assistant.io/docs/automation/testing/), [Troubleshooting](https://www.home-assistant.io/docs/automation/troubleshooting/) |
| GitHub Actions | Starter workflows recommended from the repo's languages; re-run a workflow with debug logging on. | [Workflow templates](https://docs.github.com/en/enterprise-server@3.12/actions/writing-workflows/using-workflow-templates), [Debug logging](https://docs.github.com/en/actions/how-tos/monitor-workflows/enable-debug-logging) |
| PagerDuty Event Orchestration | Rule builder with conditions on event fields, ordered rule sets (first match wins), sample events used while writing extraction variables, advanced condition language as an escape hatch. A dedicated "test with a fake event" button was not found in the docs (unverified). | [Event Orchestration](https://docs.pagerduty.com/ai-automation/aiops/event-orchestration) |
| Datadog Workflow Automation | Typing `{{` suggests variables; a Context Variables tab lists what a step can use; test one step with hand-set sample inputs; run history links to the failing step with inputs, outputs and error; "Fix with AI" needs confirmation. | [Variables](https://docs.datadoghq.com/actions/workflows/variables/), [Test and debug](https://docs.datadoghq.com/actions/workflows/test_and_debug/) |
| incident.io | One trigger, optional conditions, ordered steps; start from a template; test against a real incident (conditions cannot be tested, and only saved workflows can be). | [Workflows](https://docs.incident.io/workflows) |
| Grafana alerting | Preview the rule condition against live data before saving; preview which notification policy would route an alert; "Test" sends a sample alert to a contact point without saving. | [Alerting tutorial](https://grafana.com/tutorials/alerting-get-started-pt2), [Test contact points](https://grafana.com/blog/new-in-grafana-8-2-test-contact-points-for-alerts-before-they-fire) |
| Opsgenie | Not researched; no source fetched. | n/a |

Contextual help sources:

- Carbon design system: a toggletip opens on click or Enter, may hold links, closes on Escape; keep critical information on the page, not in the popover. [Toggletip](https://carbondesignsystem.com/components/toggletip/usage/)
- Nielsen Norman Group: tooltip text should add detail not repeat the label, must work by keyboard, and requirements belong on the page. [Tooltip guidelines](https://www.nngroup.com/articles/tooltip-guidelines/)
- Progressive disclosure: show the common options first, specialist ones on request, with a clearly labelled route to them. [NN/g](https://www.nngroup.com/articles/progressive-disclosure/)
- W3C ARIA authoring practices: Escape dismisses, focus stays on the trigger; interactive content does not belong in a tooltip. [Tooltip pattern](https://www.w3.org/WAI/ARIA/apg/patterns/tooltip/)
- GOV.UK: hide only what some users need, never what most need. [Details](https://design-system.service.gov.uk/components/details/)

### Cross-cutting patterns, ranked by first-timer impact

1. Real or example data shown as named fields (Zapier, Make, PagerDuty).
2. Pick fields instead of typing paths (Make panel, Datadog suggestions).
3. Test one thing in isolation with fake or pinned data, without saving (n8n, Datadog, Home Assistant, Grafana).
4. Templates as the starting point, ideally context aware (n8n, GitHub, Home Assistant blueprints).
5. Live preview of the outcome before saving (Grafana, n8n expressions).
6. Explain a run step by step, with AI help for failures (Home Assistant traces, Make, Datadog).
7. Natural-language drafting that yields an editable draft, then forces a test (Zapier Copilot).
8. Debug from real past data (n8n, GitHub re-run).
9. Progressive disclosure with a visual-to-code escape hatch (Home Assistant YAML).
10. Short contextual help in a toggletip; essentials stay on the page.

## 2. Audit of Checkstack before this change

| Pattern | State before | Note |
| --- | --- | --- |
| Templates | Present: Templates tab, `listAutomationTemplates`, `?template=` seeding. | Empty list did not point at them. |
| Natural-language drafting | Present: `automation.propose` with dry run and confirm card. | Not discoverable from the UI. |
| Variable picker | Present: `fx` tree picker for expressions, `{{` autocomplete, staged field/operator/value completion in the filter builder. | No example values; hint text was clipped. |
| Sample data | Run now pre-fills payload from the last run or a schema skeleton. | Only reachable after saving; no check without running. |
| Test without side effects | Playground tab (renderTemplate), script test panel with replay. | No way to test a trigger filter. |
| Inline validation | `{{ }}` in an expression flagged inline; backend `validateDefinition` issues as card badges and blockers next to Save. | No fix offered. |
| Explain a run | Run detail page with trigger payload, per-step status and errors. | No AI explanation (proposal below). |
| Contextual help | Field descriptions inline in generated forms; nothing for built-in fields. | No consistent affordance. |
| Layout defects | Filter row clipped the path (`rigger.payload.status`) and the hint wrapped between `{{` and `}}`. | Fixed. |

## 3. Implemented

- Layout: filter condition row is a container-query grid (field gets the wide column, stacks on narrow widths); hint and error keep `{{ }}` together in a nowrap `<code>`; the TemplateValueInput wrapper no longer relies on `flex-1` inside block parents; window inputs stack on small screens; combinator children can shrink; wrapped rows get gaps.
- `FieldHelp` / `LabelWithHelp` in `@checkstack/ui` (toggletip, accessible name "Help: <field>", Escape/outside click closes, no animation in low-power mode) with a Storybook story and tests. `x-help` JSON Schema extension rendered by `DynamicForm`, carried by `configString({ "x-help": ... })`.
- `AUTOMATION_FIELD_HELP` in `@checkstack/automation-common`: help for automation name, run as, enabled, concurrency mode / scope / max runs, group, trigger event / id / filter / dwell / rate / partition, every condition kind, condition expression syntax, templating and variables, every action kind, action id / on failure, script, connections, Run now and sample event. Rendered into the AI guidance as "Automation field reference".
- Filter field picker shows an example value for each payload field.
- "Test with a sample event" under trigger filters (and wait-for-event filters): editable example payload built from the event schema, live match / no match / error verdict using the template engine the trigger itself uses.
- One-click "Remove them for me" fix for `{{ }}` in expression fields.
- Guided empty state on the Automations list (template, assistant, blank) and when/if/then wording on the editor's section headings and empty hints.
- Concurrency scope is now editable on the metadata card.
- Docs, docs index, changesets, tests for every logic piece.

### Implemented since (follow-up)

- Proposal 1: run explanation (`explainRun`), "Check this event" / "Check an event" (`checkEvent`), "Explain with the assistant".
- Proposal 2: example values in the fx picker and `{{` completion, from the last run (redacted) or the schema, labelled (`getExampleScope`).
- Proposal 3: `useOpenAssistant()` (ai-frontend), used by the empty state and "Ask the assistant to change this" (draft attached as YAML).
- Proposal 4: "Test this step" (`testStep`: preview / dry run / confirmed execute), `dryRun` on action definitions, `supportsDryRun` in registry info.
- Quiet validation: errors show only after a field is touched or a save was attempted.

Known scope limits: `checkEvent` and `getExampleScope` use the automation's OWN runs (never other automations', which could leak data the caller cannot read), then a schema example; the dry-run hook is implemented for `log` and `notify_user`, other plugins add `dryRun` to their actions as they opt in.

## 4. Remaining proposals (ranked by impact / effort)

| # | Proposal | Impact | Effort |
| --- | --- | --- | --- |
| 1 | Run explanation on the run page: "why did it fail / why did it not fire" in plain words, plus an AI "explain this run" button (Make, Datadog, Home Assistant traces). | High | M |
| 2 | Sample values everywhere a variable picker appears (fx tree, `{{` completion), using the last real run's payload when one exists (Zapier, Make). | High | M |
| 3 | Pass the editor's current draft to the assistant ("Improve this automation") and let the empty state prefill the assistant prompt. Needs a way to open the assistant panel with a prompt. | High | M |
| 4 | Test a single step with fake upstream data (Datadog, Home Assistant "Run action"); dry-run mode that renders every template without executing actions. | High | L |
| 5 | Debug from a past run: "Open in editor with this run's data" (n8n). Backend `getRunScopeForReplay` already exists. | Medium | M |
| 6 | Guided "when / if / then" first-run wizard with 3 questions that seeds a draft. | Medium | M |
| 7 | Template previews before use (Home Assistant blueprints) and "recommended for you" based on connected integrations and systems (GitHub). | Medium | M |
| 8 | Rich `x-help` on built-in action config fields (most today rely on one-line descriptions). | Medium | S per plugin |
| 9 | Evaluate structured conditions (numeric / time / state) against the sample event too. | Low | S |
| 10 | Condition-level test button for incident.io-style "conditions cannot be tested" gap: show per-condition verdicts on a run page. | Medium | M |
