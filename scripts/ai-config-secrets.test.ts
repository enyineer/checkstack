import { describe, expect, test } from "bun:test";
import type { z } from "zod";
import { healthCheckContract } from "../core/healthcheck-common/src/index.ts";
import { HealthcheckProposeInputSchema } from "../core/healthcheck-backend/src/ai/healthcheck-propose.ts";
import { HealthcheckUpdateInputSchema } from "../core/healthcheck-backend/src/ai/healthcheck-update.ts";
import { createHealthCheckConfigValidators } from "../core/healthcheck-backend/src/config-registry-validator.ts";
import { AutomationProposeInputSchema } from "../core/automation-backend/src/ai/automation-propose.ts";
import { createActionConfigValidator } from "../core/automation-backend/src/config-registry-validator.ts";
import { StepTestInputSchema } from "../core/automation-common/src/explain-schemas.ts";
import { createToolInputRedactor, redactToolCallInputs } from "../core/ai-backend/src/redact-input.ts";
import { scrubModelMessages } from "../core/ai-backend/src/chat/scrub-content.ts";
import { HttpHealthCheckStrategy } from "../plugins/healthcheck-http-backend/src/strategy.ts";
import { KubernetesHealthCheckStrategy } from "../plugins/healthcheck-kubernetes-backend/src/strategy.ts";
import { snmpConfigSchema } from "../plugins/healthcheck-snmp-backend/src/schemas.ts";
import { webhookSendConfigSchema } from "../plugins/integration-webhook-backend/src/automations.ts";

/**
 * What the assistant sends as a health check or an action config reaches the
 * confirm card and the stored conversation with every secret masked. The real
 * plugin schemas decide which fields those are, whatever their names.
 */

const strategies = new Map<string, { config: { readonly schema: z.ZodType } }>([
  ["healthcheck-http.http", new HttpHealthCheckStrategy()],
  ["healthcheck-kubernetes.kubernetes", new KubernetesHealthCheckStrategy()],
  ["healthcheck-snmp.snmp", { config: { schema: snmpConfigSchema } }],
]);

const validators = new Map(
  [
    ...createHealthCheckConfigValidators({
      registry: {
        getStrategy: (id) => strategies.get(id) as never,
        getStrategiesWithMeta: () => [],
      },
      collectorRegistry: { getCollector: () => undefined, getCollectors: () => [] },
      strategyIdOf: async (id) => (id === "check-1" ? "healthcheck-snmp.snmp" : undefined),
    }),
    createActionConfigValidator({
      actionRegistry: {
        getAction: (id) =>
          (id === "integration-webhook.send"
            ? { config: { schema: webhookSendConfigSchema } }
            : undefined) as never,
        getActions: () => [],
      },
    }),
  ].map((validator) => [validator.registry.id as string, validator]),
);
const redactInput = createToolInputRedactor({ validators });

const SECRET = "s3cr3t-material-0815";
const TestNow = healthCheckContract.testNow["~orpc"].inputSchema as z.ZodType;

const webhookStep = {
  action: "integration-webhook.send",
  config: { url: "https://hook.example.test", authHeaderName: "X-Key", authHeaderValue: SECRET },
};

const calls: Array<[name: string, schema: z.ZodType, input: unknown]> = [
  ["testNow, HTTP client key", TestNow, {
    strategyId: "healthcheck-http.http",
    config: { clientKey: SECRET },
  }],
  ["testNow, kubeconfig", TestNow, {
    strategyId: "healthcheck-kubernetes.kubernetes",
    config: { kubeconfig: SECRET },
  }],
  ["propose, SNMP privacy key", HealthcheckProposeInputSchema, {
    name: "Switch",
    strategyId: "healthcheck-snmp.snmp",
    config: { v3PrivKey: SECRET },
    intervalSeconds: 60,
  }],
  ["update without a strategy id", HealthcheckUpdateInputSchema, {
    id: "check-1",
    body: { config: { v3PrivKey: SECRET } },
  }],
  ["automation.propose, nested step", AutomationProposeInputSchema, {
    name: "Notify",
    runAs: "app",
    definition: {
      name: "Notify",
      triggers: [{ event: "incident.created" }],
      actions: [
        { choose: [{ when: "true", sequence: [{ parallel: [webhookStep] }] }] },
      ],
    },
  }],
  ["automation.testStep", StepTestInputSchema, { automationId: "a", action: webhookStep }],
];

describe("secrets in the plugin configs the assistant sends", () => {
  test.each(calls)("%s", async (_name, schema, input) => {
    const { value, secrets } = await redactInput({ schema, input });
    expect(JSON.stringify(value)).not.toContain(SECRET);
    expect(secrets).toEqual([SECRET]);

    const { messages } = await redactToolCallInputs({
      messages: [
        { role: "assistant", content: [{ type: "tool-call", toolCallId: "c", toolName: "t", input }] },
      ],
      schemaOf: () => schema,
      redactInput,
    });
    expect(JSON.stringify(scrubModelMessages(messages))).not.toContain(SECRET);
  });

  test("a check that adds text to a stored secret still names it", async () => {
    const { value } = await redactInput({
      schema: TestNow,
      input: {
        strategyId: "healthcheck-http.http",
        config: { clientKey: `${SECRET}\${{ secrets.PROD_DB }}` },
      },
    });
    expect(value).toMatchObject({
      config: { clientKey: "[REDACTED]${{ secrets.PROD_DB }}" },
    });
  });

  test("the schema decides, not the name fallback", async () => {
    // `authHeaderValue` says nothing about being a secret to the fallback.
    const { secrets } = await createToolInputRedactor()({
      schema: StepTestInputSchema,
      input: { automationId: "a", action: webhookStep },
    });
    expect(secrets).toEqual([]);
  });

  test("the address stays readable", async () => {
    const { value } = await redactInput({
      schema: StepTestInputSchema,
      input: { automationId: "a", action: webhookStep },
    });
    expect(value).toMatchObject({ action: { config: { url: "https://hook.example.test" } } });
  });
});
