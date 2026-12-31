import type { Meta, StoryObj } from "@storybook/react";
import type { RunExplanation } from "@checkstack/healthcheck-common";
import { RunRow } from "../src/components/CheckStatusPanel";
import {
  HealthCheckRunsTable,
  type HealthCheckRunDetailed,
} from "../src/components/HealthCheckRunsTable";

/**
 * Lists of health check runs. A row answers what failed, where and why, without
 * opening the run: the reason stands in full (two lines) after the result.
 */
const meta: Meta = {
  title: "Health checks/Run lists",
  parameters: { layout: "padded" },
};
export default meta;
type Story = StoryObj;

const explained = (headline: string): RunExplanation => ({ headline, items: [], rules: [] });
const minutesAgo = (minutes: number) => new Date(Date.now() - minutes * 60_000);

const runs: HealthCheckRunDetailed[] = [
  {
    id: "1",
    configurationId: "c1",
    configurationName: "Checkout journey",
    systemId: "s1",
    status: "unhealthy",
    timestamp: minutesAgo(24),
    environmentId: "prod",
    result: { status: "unhealthy", metadata: {} },
    explanation: explained(
      "Step 3 “Pay with card”: Status code is 200 (got 503). The steps after it did not run, because each one needs a value from the payment confirmation that never came back.",
    ),
  },
  {
    id: "2",
    configurationId: "c2",
    configurationName: "Orders database",
    systemId: "s2",
    status: "unhealthy",
    timestamp: minutesAgo(65),
    environmentId: "prod",
    result: { status: "unhealthy", metadata: { connected: false, transport: { stage: "connect" } } },
    explanation: explained("Could not connect to orders-db:5432: connection refused"),
  },
  {
    id: "3",
    configurationId: "c1",
    configurationName: "Checkout journey",
    systemId: "s1",
    status: "healthy",
    timestamp: minutesAgo(90),
    environmentId: "prod",
    result: { status: "healthy", metadata: {} },
  },
];

const systemNames = new Map([
  ["s1", "checkout-api"],
  ["s2", "orders-service-with-a-long-name"],
]);

const Table = () => (
  <HealthCheckRunsTable
    runs={runs}
    loading={false}
    environmentLabels={[{ id: "prod", name: "production" }]}
    subjects={{ systemNames }}
  />
);

export const LongReason: Story = { render: Table };
export const LongReasonPhone: Story = {
  render: Table,
  globals: { viewport: { value: "phone" } },
};

export const Empty: Story = {
  render: () => <HealthCheckRunsTable runs={[]} loading={false} environmentLabels={[]} />,
};

/** The rows of "Latest runs": time and arrow stay together on a phone. */
export const LatestRunsPhone: Story = {
  render: () => (
    <ul className="divide-y divide-border rounded-md border border-border bg-card">
      {runs.map((run) => (
        <li key={run.id} className="px-3 py-2 text-sm">
          <RunRow run={run} system={systemNames.get(run.systemId) ?? ""} environment="production" />
        </li>
      ))}
    </ul>
  ),
  globals: { viewport: { value: "phone" } },
};
