import type { Meta, StoryObj } from "@storybook/react";
import { useState } from "react";
import type { HealthCheckStrategyDto } from "@checkstack/healthcheck-common";
import { QuickStartBody } from "../src/components/FirstCheckWizard";
import {
  quickStartChoices,
  quickStartFieldsSchema,
  type QuickStartProblem,
} from "../src/components/FirstCheckWizard.logic";

/**
 * The health check quick start (Monitors > Health checks > Quick start): the
 * featured type chips, then ONLY the fields the picked type cannot work
 * without, rendered from its config schema, then an optional system. The
 * dialog around it continues in the editor or creates and starts the check.
 */
const meta: Meta = {
  title: "Health checks/Quick start",
  parameters: { layout: "padded" },
};
export default meta;
type Story = StoryObj;

const strategies: HealthCheckStrategyDto[] = [
  {
    id: "healthcheck-http",
    displayName: "HTTP",
    category: "networking",
    configSchema: { type: "object", properties: {} },
    templates: [
      {
        id: "website",
        label: "Website or API",
        icon: "Globe",
        featured: 0,
        description: "Request a URL and check the response.",
        collectors: [{ collectorId: "healthcheck-http.request" }],
      },
    ],
  },
  {
    id: "healthcheck-tcp",
    displayName: "TCP",
    category: "networking",
    configSchema: {
      type: "object",
      properties: {
        host: { type: "string", title: "Host", minLength: 1 },
        port: { type: "number", title: "Port", minimum: 1, maximum: 65_535 },
        timeout: { type: "number", default: 5000 },
      },
      required: ["host", "port", "timeout"],
    },
    templates: [
      { id: "port", label: "Port", icon: "Plug", featured: 1, collectors: [] },
    ],
  },
];

const requestSchema = {
  type: "object",
  properties: {
    url: { type: "string", title: "URL", format: "uri" },
    method: { type: "string", default: "GET" },
  },
  required: ["url", "method"],
};

const choices = quickStartChoices({ strategies });

function QuickStartDemo({
  initialKey,
  problems = [],
}: {
  initialKey?: string;
  problems?: QuickStartProblem[];
}) {
  const [key, setKey] = useState(initialKey);
  const [strategyValues, setStrategyValues] = useState<Record<string, unknown>>({});
  const [itemValues, setItemValues] = useState<Record<string, unknown>>({});
  const choice = choices.find((candidate) => candidate.key === key);
  const isHttp = choice?.strategy.id === "healthcheck-http";
  return (
    <div className="max-w-xl rounded-lg border bg-card p-4">
      <QuickStartBody
        choices={choices}
        loading={false}
        choice={choice}
        onPick={(next) => setKey(next.key)}
        fieldsReady
        strategyFields={
          choice
            ? quickStartFieldsSchema({
                schema: choice.strategy.configSchema,
                prefilled: choice.template.config,
              })
            : undefined
        }
        itemFields={isHttp ? quickStartFieldsSchema({ schema: requestSchema }) : undefined}
        strategyValues={strategyValues}
        itemValues={itemValues}
        onStrategyValuesChange={setStrategyValues}
        onItemValuesChange={setItemValues}
        systemPicker={({ id }) => (
          <select id={id} className="h-9 w-full rounded-md border bg-background px-2 text-sm">
            <option>Payments API</option>
            <option>Billing</option>
          </select>
        )}
        problems={problems}
      />
    </div>
  );
}

/** Nothing picked yet: only the type chips. */
export const PickAType: Story = { render: () => <QuickStartDemo /> };

/** Website or API: asks for the URL only (method has a default). */
export const WebsiteOrApi: Story = {
  render: () => <QuickStartDemo initialKey="healthcheck-http:website" />,
};

/** Port: asks for host and port (timeout has a default). */
export const Port: Story = {
  render: () => <QuickStartDemo initialKey="healthcheck-tcp:port" />,
};

/** After "Create and start" with a missing field. */
export const WithProblems: Story = {
  render: () => (
    <QuickStartDemo
      initialKey="healthcheck-http:website"
      problems={[{ part: "item", path: "url", message: "Enter a URL" }]}
    />
  ),
};
