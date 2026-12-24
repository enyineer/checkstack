import type { Meta, StoryObj } from "@storybook/react";
import { ConnectionsTable } from "../src/components/ConnectionsTable";
import { ConnectionUses } from "../src/components/ConnectionUses";

const at = new Date("2026-07-01T09:00:00Z");
const connection = ({ id, name }: { id: string; name: string }) => ({
  id,
  providerId: "integration-jira.jira",
  name,
  configPreview: {},
  storedSecretFields: [],
  createdAt: at,
  updatedAt: at,
});

/** The saved connections of one provider, on Settings > Integrations. */
const meta: Meta<typeof ConnectionsTable> = {
  title: "Integrations/Connections",
  component: ConnectionsTable,
  parameters: { layout: "padded" },
  args: {
    icon: "SquareKanban",
    can: { test: true, edit: true, delete: true },
    testResults: {},
    onTest: () => {},
    onEdit: () => {},
    onDelete: () => {},
    connections: [
      connection({ id: "c1", name: "Production Jira" }),
      connection({
        id: "c2",
        name: "Accounts receivable and customer billing Jira of the Berlin office",
      }),
      connection({ id: "c3", name: "Sandbox" }),
    ],
  },
};
export default meta;
type Story = StoryObj<typeof ConnectionsTable>;

/** Before any test ran: "Not tested yet". */
export const NotTestedYet: Story = {};

/** One works, one does not and says why. */
export const Tested: Story = {
  args: {
    testResults: {
      c1: { ok: true, message: "Connected to Jira." },
      c2: { ok: false, message: 'Could not resolve host "jira.example.com".' },
    },
  },
};

/** A long name on the narrowest phone: the name gets the width, the state is under it. */
export const Phone: Story = {
  args: Tested.args,
  decorators: [
    (Story) => (
      <div className="w-[320px]">
        <Story />
      </div>
    ),
  ],
};

/** What the question before a deletion says about who still needs the connection. */
export const WhatUsesIt: Story = {
  render: () => (
    <div className="max-w-sm rounded-lg border border-border bg-card p-4 text-sm text-muted-foreground">
      <ConnectionUses
        shown={[
          { kindLabel: "Automation", name: "Open a ticket when checkout is down" },
          { kindLabel: "On-call schedule", name: "Platform primary" },
        ]}
        more="And 2 more that you do not have access to."
      />
    </div>
  ),
};
