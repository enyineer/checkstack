import { z } from "zod";
import { APP_DOC_SLUGS, docsPath } from "@checkstack/common";

/**
 * Field help: the short "what is this, how does it work, show me an example"
 * text behind every "i" button in the automation editor.
 *
 * ONE definition serves the UI and AI agents. The editor renders each entry in
 * a popover (`FieldHelp` in `@checkstack/ui`); the automation AI guidance
 * (`renderFieldHelpMarkdown`) embeds the very same text, so an agent explains a
 * field and builds a config with the same rules a user reads.
 *
 * Keep entries short: `summary` is one sentence, `details` two or three, and
 * `example` a literal value an author could paste. Say `{{ }}` and bare
 * expressions exactly as the engine treats them (see `expression-validation`).
 */
export const FieldHelpSchema = z.object({
  summary: z.string().min(1).describe("One sentence: what the field does."),
  details: z
    .string()
    .optional()
    .describe("Two or three sentences: how it works and when to use it."),
  example: z
    .string()
    .optional()
    .describe("A literal example value the author could paste."),
  docsPath: z
    .string()
    .regex(/^\/[a-z0-9\-/#]*$/)
    .optional()
    .describe(
      "Same-origin path of the docs page, built with docsPath() from @checkstack/common.",
    ),
});

export type FieldHelp = z.infer<typeof FieldHelpSchema>;

const AUTOMATIONS_DOCS = docsPath({ slug: APP_DOC_SLUGS.automations });

/**
 * Every help entry, keyed by a stable field id. The id is also what the editor
 * passes to `<FieldHelp>`; add a key here before wiring a new field.
 */
export const AUTOMATION_FIELD_HELP = {
  // ─── Metadata ──────────────────────────────────────────────────────────
  "automation.name": {
    summary: "A short name that says what the automation does.",
    details:
      "Shown in the list, in run history and in notifications. Describe the outcome, not the mechanism.",
    example: "Open a Jira issue when a critical incident starts",
  },
  "automation.runAs": {
    summary: "The service account whose permissions the automation runs with.",
    details:
      "Actions are authorized as this account, not as you, so a run keeps working when you are away. Pick an account whose roles cover every action you use; otherwise those actions fail with a permission error.",
    example: "automation-bot",
    docsPath: docsPath({ slug: APP_DOC_SLUGS.teamsAndAccess }),
  },
  "automation.enabled": {
    summary: "Turns the automation on or off without deleting it.",
    details:
      "A disabled automation ignores its triggers and never starts a run. Build and test with it off, then enable it when you are happy.",
    docsPath: AUTOMATIONS_DOCS,
  },
  "automation.mode": {
    summary: "What happens when something new starts it while a run is still going.",
    details:
      "single skips the new event (safest), parallel runs both side by side, queued waits for the current run to finish, restart cancels the current run and starts over.",
    example: "single",
    docsPath: AUTOMATIONS_DOCS,
  },
  "automation.concurrencyScope": {
    summary: "Whether any run counts as already running, or only one about the same system or incident.",
    details:
      "With 'automation' one run blocks every other. With 'context_key' each system (or incident) gets its own slot, so a run for system A does not block system B.",
    example: "context_key",
  },
  "automation.maxRuns": {
    summary: "The most runs allowed at once.",
    details:
      "Only used when runs may overlap (parallel) or wait (queued). Above the limit, new events are dropped (parallel) or keep waiting (queued).",
    example: "10",
  },
  "automation.group": {
    summary: "An optional label that sorts the automations list into sections.",
    example: "Incident response",
  },

  // ─── Triggers ──────────────────────────────────────────────────────────
  "trigger.event": {
    summary: "The thing that starts the automation: a platform event, a schedule or an interval.",
    details:
      "When the event happens (and the trigger filter passes) a run starts. Its data is available as trigger.payload in conditions, filters and templates.",
    example: "incident.incident.created",
    docsPath: AUTOMATIONS_DOCS,
  },
  "trigger.id": {
    summary: "A name for this trigger, so conditions can tell triggers apart.",
    details:
      "Use it in a condition such as trigger.id == \"night-shift\" when one automation has several triggers. A unique id is generated if you leave it blank.",
    example: "night-shift",
  },
  "trigger.filter": {
    summary: "Only start a run when the event matches. Leave empty to react to every event.",
    details:
      "Pick a field, an operator and a value. The builder writes a bare expression for you (no {{ }}); switch to Expression to write your own. It sees only the event of this trigger.",
    example: 'trigger.payload.severity == "critical"',
    docsPath: AUTOMATIONS_DOCS,
  },
  "trigger.dwell": {
    summary: "Start a run only if it is still so after a while.",
    details:
      "Checkstack re-checks at the end of the period, so a short blip does not start a run. Use it when something often fails and recovers by itself.",
    example: "30 minutes",
  },
  "trigger.window": {
    summary: "Start a run only after it happened several times within a time.",
    details:
      "Counts the events that met the condition, for each system unless you choose something else to count by. 'Every time from then on' starts a run for each event once the number is reached; 'Once' only for the first.",
    example: "3 events within 60 minutes",
  },
  "trigger.partitionBy": {
    summary: "What is counted separately, for example each system.",
    details:
      "A field of the event, without {{ }}. Leave it empty to count per system or per automation, depending on the trigger.",
    example: "trigger.payload.systemId",
  },

  // ─── Conditions ────────────────────────────────────────────────────────
  "condition.kind": {
    summary: "A check that must pass before the actions run.",
    details:
      "Use structured kinds (numeric, time of day, system state) when they fit and the free-form expression only for the rest. Combine checks with and, or and not.",
    docsPath: AUTOMATIONS_DOCS,
  },
  "condition.expression": {
    summary: "A bare expression that is true or false.",
    details:
      "Reference fields directly with dots, for example trigger.payload.severity. Do NOT wrap them in {{ }}: that is template syntax and fails in a condition. Operators: == != > >= < <= and, or, not, in, contains.",
    example: 'trigger.payload.severity == "high" and trigger.payload.open == true',
    docsPath: AUTOMATIONS_DOCS,
  },
  "condition.operator": {
    summary: "How the field is compared with the value.",
    details:
      "The list depends on the field type: text offers equals, contains and starts with; numbers offer greater and less than; enums offer is one of.",
    example: "equals",
  },
  "condition.path": {
    summary: "The field of the event to look at, as a dotted path.",
    details:
      "Start typing or open the list to pick from the fields this event really carries. Paths begin with trigger.payload for event data.",
    example: "trigger.payload.status",
  },
  "condition.numericState": {
    summary: "Compares a number (a metric, a count) against a threshold.",
    details:
      "'above' and 'below' are exclusive. 'between' needs both. The value is a path such as health.system.p95_latency_ms.",
    example: "health.system.p95_latency_ms above 500",
  },
  "condition.time": {
    summary: "Passes only during certain hours or weekdays.",
    details:
      "Use after/before for a daily window (it may cross midnight) and weekdays to limit days. The timezone defaults to UTC, so set an IANA name like Europe/Berlin for local time.",
    example: "after 22:00, before 06:00, Europe/Berlin",
  },
  "condition.state": {
    summary: "Passes while a system is in a given health status.",
    details:
      "Optionally require that it has held the status for a minimum time, which filters out brief blips.",
    example: "checkout is unhealthy for 10 minutes",
  },

  // ─── Templating ────────────────────────────────────────────────────────
  "template.syntax": {
    summary: "Insert live values into text with double curly braces.",
    details:
      "Write {{ trigger.payload.title }} anywhere an action field takes text. Add filters with a pipe, for example {{ trigger.payload.severity | upper }}. Type {{ to open the list of variables available at this step.",
    example: "Incident {{ trigger.payload.title }} is {{ trigger.payload.severity | upper }}",
    docsPath: AUTOMATIONS_DOCS,
  },
  "template.variables": {
    summary: "Which values you can use depends on where you are in the automation.",
    details:
      "trigger.* is the event that started the run. artifacts.<actionId>.<type>.<field> is the output of an earlier action that has an id. var.* holds variables you set. repeat.item and repeat.index exist inside a repeat. The picker lists exactly what is in scope.",
    example: "{{ artifacts.find_issue.issue_search.found }}",
  },

  // ─── Actions ───────────────────────────────────────────────────────────
  "action.id": {
    summary: "A name that lets later steps use this step's output.",
    details:
      "Letters, digits and underscores, not starting with a digit. Without an id nothing downstream can read what this step produced.",
    example: "find_issue",
  },
  "action.continueOnError": {
    summary: "Keep going when this step fails.",
    details:
      "By default a failing step stops the run. Turn this on for optional steps such as a notification you can live without.",
  },
  "action.enabled": {
    summary: "Skip this step without deleting it.",
    details: "Handy while testing: switch a step off, run, then switch it back on.",
  },
  "action.provider": {
    summary: "Calls an integration or built-in action, such as sending a notification or creating a ticket.",
    details:
      "Fill in the form it shows. Text fields accept {{ }} templates so the call can use the trigger's data.",
    docsPath: AUTOMATIONS_DOCS,
  },
  "action.choose": {
    summary: "If / else-if / else branching.",
    details:
      "The first branch whose condition is true runs; the 'else' steps run when none match. Conditions are bare expressions with no {{ }}.",
    example: 'when trigger.payload.severity == "critical"',
  },
  "action.parallel": {
    summary: "Run several steps at the same time and wait for all of them.",
  },
  "action.sequence": {
    summary: "Group steps that run one after another.",
  },
  "action.delay": {
    summary: "Pause the run for a fixed time, or a time computed from a template.",
    details:
      "The run sleeps and continues afterwards, even across restarts. Use a template for computed waits, for example {{ trigger.payload.retryAfter }}.",
    example: "300 seconds",
  },
  "action.repeat": {
    summary: "Run steps several times.",
    details:
      "count repeats N times; for_each runs once per item of a list (repeat.item); while and until loop on a condition, capped by max iterations as a safety net.",
    example: "for_each {{ trigger.payload.systemIds }}",
  },
  "action.variables": {
    summary: "Compute values once and reuse them in later steps.",
    details: "Each variable becomes var.<name>. Values may be literals or {{ }} templates.",
    example: "ticket_title = Incident {{ trigger.payload.title }}",
  },
  "action.condition": {
    summary: "Stop the run here unless a condition holds.",
    details: "A guard in the middle of a run. If it is false the run halts and is marked stopped.",
    example: "artifacts.find_issue.issue_search.found != true",
  },
  "action.stop": {
    summary: "End the run on purpose, optionally marking it as an error.",
  },
  "action.setSubject": {
    summary: "Make the run about systems, for conditions on this run's system.",
    details:
      "From an earlier step's output: the systems its schema marks as system references (for example the systems of an incident) become this run's systems. Or list system ids, templates allowed. Replace swaps the run's systems; Add keeps the current ones too.",
    example: "{{ artifacts.open_incident.incident }}",
  },
  "action.findArtifact": {
    summary: "Look up what an earlier run created, to continue its work.",
    details:
      "Finds the newest result of a kind: from this automation, any automation the run-as account can read, or one automation by id. Key subject matches results about this run's system; a key template matches that value; no key matches any. The match is read as artifacts.<id>.<name> and is empty when nothing matches.",
    example: "type integration-jira.issue, key subject, state open",
  },
  "action.closeArtifact": {
    summary: "Mark a result of this automation as done.",
    details:
      "Later find_artifact steps looking for open results no longer match it, and run retention may delete its run. Nothing happens when the reference is empty or already closed.",
    example: "{{ artifacts.open_issue.issue }}",
  },
  "action.waitForTrigger": {
    summary: "Pause until another event arrives, or a timeout passes.",
    details:
      "The optional filter sees only the incoming event. When the timeout passes the run continues without the event unless you stop it.",
    example: "wait for incident.incident.resolved, timeout 3600 seconds",
  },
  "action.waitUntil": {
    summary: "Pause until a condition becomes true, or a timeout passes.",
    details:
      "Re-checked as state changes. 'Continue on timeout' decides whether the run proceeds or fails when the time is up.",
  },
  "action.script": {
    summary: "Run your own TypeScript when no built-in action fits.",
    details:
      "The script gets the run's context and may return a value that later steps read as artifacts.<id>.script_result.result. Use Test script to try it with a sample context first.",
  },
  "action.connection": {
    summary: "The connection to another tool, such as Jira or Slack.",
    details:
      "Connections are set up once under Settings, then picked here, so secrets never live inside the automation.",
    docsPath: docsPath({ slug: APP_DOC_SLUGS.integrations }),
  },

  // ─── Testing ───────────────────────────────────────────────────────────
  "test.runNow": {
    summary: "Start a real run right now, as if something had happened.",
    details:
      "The fields start with the values of the trigger's last run. Steps do what they always do, so try it with an automation that does no harm.",
    docsPath: AUTOMATIONS_DOCS,
  },
  "test.sampleEvent": {
    summary: "Check a filter against an example event without running anything.",
    details:
      "Edit the sample JSON and see whether the filter would match. Nothing is saved or sent.",
  },
} as const satisfies Record<string, FieldHelp>;

export type AutomationFieldHelpId = keyof typeof AUTOMATION_FIELD_HELP;

/**
 * Render the whole registry as markdown for the AI guidance, so an agent has
 * the same explanations the editor shows.
 */
export function renderFieldHelpMarkdown(): string {
  return Object.entries(AUTOMATION_FIELD_HELP as Record<string, FieldHelp>)
    .map(([id, help]) => {
      const parts = [`- \`${id}\`: ${help.summary}`];
      if (help.details) parts.push(help.details);
      if (help.example) parts.push(`Example: \`${help.example}\`.`);
      return parts.join(" ");
    })
    .join("\n");
}
