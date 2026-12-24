import type { AiGuidanceSection } from "@checkstack/ai-backend-api";

/**
 * How to set up a telemetry source well: discover the source types this
 * instance has, pick the target streams, test, then create. Contributed through
 * `aiGuidanceExtensionPoint`, so it reaches the chat / headless prompt and the
 * MCP instructions only for principals who can use the source tools.
 *
 * Telemetry is a platform package: it names only its own tools. The streams
 * belong to the signal plugins (logs, metrics, traces), whose own guidance and
 * create tools an agent finds through tool search.
 */
export const TELEMETRY_SOURCE_INSTRUCTION =
  "Telemetry sources bring logs, metrics and traces into streams. To add one, " +
  "discover, pick the streams, test, then create. " +
  "1) Discover: {{tool:telemetry.listSourceTypes}} lists the source types this " +
  "instance has (pass signal to narrow it to logs, metrics or traces). Each " +
  "has the signals it can emit, its modes and its config as JSON Schema " +
  "(configSchema). Modes: pull polls an endpoint on an interval (pull.minIntervalSeconds " +
  "is the floor), push and webhook receive what a sender posts to the listed " +
  "endpoints, listener and derive build data inside the platform. " +
  "2) Pick the streams: a source delivers each signal to exactly one stream " +
  "(bindings: [{ signal, streamId }]). List the streams you may bind with " +
  "{{tool:telemetry.listBindableStreams}} for each signal. The stream must " +
  "exist first; if it does not, find the stream plugin's create tool with " +
  "tool search and create it. " +
  "3) Test a pull source before saving with {{tool:telemetry.testSourceConfig}} " +
  "(sourceTypeId and config, nothing is saved); fix the URL or credentials until " +
  "it passes. Write credentials as ${{ secrets.NAME }} references instead of " +
  "pasting values. " +
  "4) Create with {{tool:telemetry.createSource}}: sourceTypeId, name, config " +
  "shaped by the configSchema, bindings, and intervalSeconds for pull types " +
  "(omit it for the type's default). For webhook and push types a secret or " +
  "token is generated and redacted from your result: tell the operator to " +
  "replace it on the source in the UI to see a new one and configure the sender with " +
  "it. " +
  "To check or change a source, find it with {{tool:telemetry.listSources}} " +
  "(filter by streamId, signal or sourceTypeId), read it with " +
  "{{tool:telemetry.getSource}}, re-test it with its stored secrets with " +
  "{{tool:telemetry.testExistingSource}} and change it with " +
  "{{tool:telemetry.updateSource}} (an omitted secret key keeps its stored " +
  "value). Common mistakes: binding a signal the type does not emit, two " +
  "bindings for one signal, a config key the configSchema does not have, and " +
  "an invented stream id.";

/** The tools whose availability makes the telemetry source playbook relevant. */
export const TELEMETRY_SOURCE_TOOLS = [
  "telemetry.createSource",
  "telemetry.listSourceTypes",
];

/** Guidance sections the telemetry plugin contributes. */
export function buildTelemetryGuidance(): AiGuidanceSection[] {
  return [
    {
      id: "sources",
      label: "Adding telemetry sources",
      body: TELEMETRY_SOURCE_INSTRUCTION,
      tools: TELEMETRY_SOURCE_TOOLS,
    },
  ];
}
