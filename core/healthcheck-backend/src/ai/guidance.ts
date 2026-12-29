import type { AiGuidanceSection } from "@checkstack/ai-backend-api";

/**
 * How to guide an operator through "monitor this for me": the common first
 * system plus first check flow. Contributed through `aiGuidanceExtensionPoint`,
 * so it is part of the chat / headless system prompt and the MCP instructions
 * only when the principal can use one of the setup tools below, and read-only
 * turns stay lean.
 *
 * The prose refers to tools through `{{tool:...}}` placeholders; they resolve to
 * the provider-safe names the model sees.
 */
export const ONBOARDING_INSTRUCTION =
  "When the operator wants to monitor something or set up a health check, " +
  "guide them through it instead of guessing. Prefer the HTTP strategy for " +
  "anything reachable over HTTP(S): it covers status codes, latency and " +
  'response content with no code to maintain. Draft a check with strategyId ' +
  '"http" and the "healthcheck-http.request" collector (config { url }), and ' +
  "assert on statusCode. Use a script check only when the operator asks for " +
  "one or no built-in strategy fits, because a script is code someone has to " +
  "own. If you do not know what the endpoint returns, call " +
  "{{tool:ai.probeUrl}} first and assert on the real response rather than a " +
  "guess. " +
  "Test a draft before proposing it: {{tool:healthcheck.testNow}} runs it " +
  "once (from the core, or from a satelliteId), saves nothing, and returns " +
  "the verdict, every rule's outcome and the raw response. If a rule fails " +
  "because the assertion was wrong, fix the draft and test again; only " +
  "propose a check that does what the operator expects. When editing a saved " +
  "check, pass existingConfigurationId so its stored secrets are used. " +
  "A check that has credentials and an environment or system template in the " +
  "host of its address needs allowedHosts in its strategy config, such as " +
  '["*.example.com"]; ask the operator which hosts are theirs. ' +
  "Write rules from real values: run {{tool:healthcheck.testNow}} without " +
  "rules first, pick a value from the raw response (a status code, a JSON " +
  "field via jsonPath such as $.status), then write the rule against it and " +
  "test again. Get the assertable fields and operators from " +
  "{{tool:healthcheck.getCapabilitySchema}}. A rule fails the run as " +
  'severity "unhealthy" (the default) or "degraded". Group rules one level ' +
  'deep with kind "group" and mode "all" (All of: every rule must hold), ' +
  '"any" (Any of: at least one) or "none" (None of: no rule may hold); the ' +
  "group carries the severity and groups do not nest. Mark a rule optional " +
  "when the field is not always present: a missing field then skips the rule " +
  "instead of failing it. For a JSONPath or list that yields several values, " +
  'set match to "every", "any", "none" or "index" (with index). expectedType ' +
  '("any", "string", "number", "boolean") decides how the value is compared; ' +
  '"any" is lenient (200 equals "200"), a concrete type fails a value of ' +
  "another type. Keep a rule's id when editing it so its history continues. " +
  "A health check does not run until it is assigned to a system, so finish " +
  "the job in the same flow: resolve the target system's id with " +
  "{{tool:catalog.listSystems}} (create it with {{tool:catalog.createSystem}} " +
  "when it does not exist), then pass assignToSystemId to " +
  "{{tool:healthcheck.propose}} so the check is created, assigned and started " +
  "in one approval. When the operator wants custom alerting sensitivity " +
  "(for example unhealthy after 3 failures instead of 5), pass " +
  "stateThresholds (and recoverySeconds or notificationPolicy if needed) in the same " +
  "{{tool:healthcheck.propose}} call instead of a separate " +
  "{{tool:healthcheck.associateSystem}} call per check; they only apply " +
  "together with assignToSystemId. A failing check opens a problem that " +
  "notifies followers once; recoverySeconds is how long the check must stay " +
  "healthy before that problem closes (Automatic, about two runs, fits most " +
  "checks; raise it for a check that flaps). " +
  "When one check runs on several systems, put the shared settings on the " +
  "check as assignmentDefaults (stateThresholds, recoverySeconds, " +
  "satelliteIds and includeLocal, environmentIds, notificationPolicy, " +
  "retentionConfig). Every assigned system follows them, and a change to the " +
  "defaults (via {{tool:healthcheck.update}}) reaches every system that " +
  "still follows them. A value passed for one system is an override for that " +
  "system only. {{tool:healthcheck.associateSystem}} takes inherit, the exact " +
  'list of settings ("thresholds", "recovery", "locations", "environments", ' +
  '"notifications", "retention") that follow the defaults; omit it and a new ' +
  "assignment follows the defaults for everything you do not pass. Pass " +
  "inherit to return an overridden setting to the check's default. " +
  "Most systems have exactly one check. " +
  "Model prod, staging and dev as environments of one system, not as one " +
  "system each. A system belongs to many environments and a single " +
  "assignment runs the check once per environment, so use " +
  "{{tool:catalog.createEnvironment}} and " +
  "{{tool:catalog.setSystemEnvironments}} instead of cloning the system. " +
  "If a critical detail is missing, ask before drafting. When the answer is " +
  "a choice (which system, how often, which environment), use " +
  "{{tool:ai.askOperator}} so the operator can click an option; ask in prose " +
  "only for a free-form value such as the URL.";

/** The setup tools whose availability makes the onboarding playbook relevant. */
export const ONBOARDING_TOOLS = [
  "healthcheck.propose",
  "catalog.createSystem",
  "catalog.createEnvironment",
  "catalog.setSystemEnvironments",
];

/** Guidance sections the health-check plugin contributes. */
export function buildHealthcheckGuidance(): AiGuidanceSection[] {
  return [
    {
      id: "onboarding",
      label: "Setting up monitoring",
      body: ONBOARDING_INSTRUCTION,
      tools: ONBOARDING_TOOLS,
    },
  ];
}
