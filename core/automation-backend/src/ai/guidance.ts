import type { AiGuidanceSection } from "@checkstack/ai-backend";
import { renderFieldHelpMarkdown } from "@checkstack/automation-common";

/**
 * How to build a working automation instead of a plausible-looking one.
 *
 * The usual failure is inventing values the platform should supply: a runAs
 * service account that does not exist, a hand-rolled HTTP call to an integrated
 * system with a placeholder URL and token, or a script whose return value is
 * never wired downstream. The section therefore asks for discovery before
 * drafting, real ids from the listing tools, integration actions over raw HTTP,
 * side-effect-free decisions, and validation before proposing.
 *
 * It names only discovery tools and never enumerates action types, so it need
 * not change when capabilities do. Do not confuse the automation discovery
 * tools with the health-check ones of the same name: these describe automation
 * actions and triggers.
 */
export const AUTOMATION_BUILDING_INSTRUCTION =
  "When you build or edit an automation, do not draft action configs from " +
  "memory, because a config that does not match the action's schema fails at " +
  "run time. First discover what is available: call " +
  "{{tool:automation.listCapabilities}}, then " +
  "{{tool:automation.getCapabilitySchema}} for each action you intend to use, " +
  "and shape every config to that schema. " +
  "Pick a runAs from {{tool:automation.listServiceAccounts}} whose " +
  "accessRules cover every requiredAccessRules of the actions you use (shown " +
  "by {{tool:automation.getCapabilitySchema}}), so the automation can really " +
  'run. Do not invent a service account; values like "system" are rejected. ' +
  "If the operator did not name a runAs and more than one account qualifies, " +
  "ask which to use, since the automation's identity is their decision. If " +
  "none holds the needed rules, tell the operator which rules to grant. " +
  "For a system Checkstack integrates with, use that integration's actions " +
  "with a real connectionId from {{tool:automation.listConnections}}. Do not " +
  "hand-roll an HTTP request to an integrated system or invent a " +
  "connectionId. When an action field offers dynamic options (a Jira " +
  "project, issue type or priority), look up the valid values with " +
  "{{tool:automation.resolveActionOptions}} instead of guessing. " +
  "Model a decision or gate (for example \"only if there is no open ticket\") " +
  "as a choose or condition over a prior query action's artifact. " +
  "Conditions have no side effects, so a gate must not be an action that also " +
  "performs I/O. " +
  "For a system Checkstack does not integrate with, write a script action " +
  "that fetches the API with secrets for auth (declare them in secretEnv and " +
  "read them from process.env) and takes the URL and parameters from an " +
  "upstream variables action. Do not hardcode a URL or token or leave a " +
  "placeholder, and tell the operator the script needs egress allowlisted to " +
  "that host. " +
  "Give every action that produces output an id and wire it downstream with " +
  "the full path {{ artifacts.<actionId>.<artifactType>.<field> }}. The " +
  "<artifactType> segment is required and easy to drop: it is the action's " +
  "produced artifact type (see {{tool:automation.getCapabilitySchema}}). A " +
  "search action that produces issue_search is read as " +
  "{{ artifacts.<actionId>.issue_search.found }}, not " +
  "{{ artifacts.<actionId>.found }}, which silently resolves to undefined and " +
  "makes any gate misfire. A script action's return value surfaces under " +
  "script_result.result, so read it as " +
  "{{ artifacts.<actionId>.script_result.result.<field> }}. " +
  "Test any script with {{tool:automation.testScript}} before calling " +
  "{{tool:automation.propose}}.";

/**
 * The same per-field explanations the editor shows behind its "i" buttons,
 * rendered from the shared registry in `automation-common` so an agent and a
 * user read identical rules (conditions take bare expressions, templates use
 * {{ }}, what each concurrency mode does, and so on).
 */
export const AUTOMATION_FIELD_REFERENCE_BODY =
  "What each automation field means and how to fill it in. Use it to explain " +
  "a field to the operator and to check a draft before " +
  "{{tool:automation.propose}}.\n\n" +
  renderFieldHelpMarkdown();

/**
 * How to explain, debug and test an automation with the new read / test tools.
 */
export const AUTOMATION_DEBUGGING_INSTRUCTION =
  "To answer why an automation run failed or did something unexpected, call " +
  "{{tool:automation.explainRun}} (not just getRun): it names the trigger, " +
  "whether the filter matched with the actual values, which condition stopped " +
  "the run, and each failed step with a reason and a suggested fix. Quote the " +
  "suggestion instead of guessing. To answer why an automation did NOT fire, " +
  "call {{tool:automation.checkEvent}} with the automation id (it uses the " +
  "last real event, or pass a payload or run id); it shows which trigger gate " +
  "or condition rejected the event and the value the event actually had. To " +
  "write a template or filter against real-looking data, call " +
  "{{tool:automation.getExampleScope}}: its values come from the last run " +
  "(redacted) or from the trigger's schema. Before saving a new action, test " +
  "it alone with {{tool:automation.testStep}}: use mode preview first (shows " +
  "the exact rendered inputs, runs nothing), then dryRun if the action " +
  "supports it. Only use mode execute after the operator confirmed, because " +
  "it has real side effects, and pass confirm true only then.";

/** The automation tools whose availability makes the playbook relevant. */
export const AUTOMATION_BUILDING_TOOLS = [
  "automation.propose",
  "automation.update",
  "automation.listCapabilities",
  "automation.getCapabilitySchema",
];

/** Guidance sections the automation plugin contributes. */
export function buildAutomationGuidance(): AiGuidanceSection[] {
  return [
    {
      id: "building",
      title: "Building automations",
      body: AUTOMATION_BUILDING_INSTRUCTION,
      tools: AUTOMATION_BUILDING_TOOLS,
    },
    {
      id: "debugging",
      title: "Explaining and testing automations",
      body: AUTOMATION_DEBUGGING_INSTRUCTION,
      tools: [
        "automation.explainRun",
        "automation.checkEvent",
        "automation.getExampleScope",
        "automation.testStep",
      ],
    },
    {
      id: "field-reference",
      title: "Automation field reference",
      body: AUTOMATION_FIELD_REFERENCE_BODY,
      tools: AUTOMATION_BUILDING_TOOLS,
    },
  ];
}
