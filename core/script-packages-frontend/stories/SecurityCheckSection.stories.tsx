import type { Meta, StoryObj } from "@storybook/react";
import { SecurityCheckSection } from "../src/components/SecurityCheckSection";

/** Known security problems of the installed packages. */
const meta: Meta<typeof SecurityCheckSection> = {
  title: "Script packages/Security check",
  component: SecurityCheckSection,
  parameters: { layout: "padded" },
};
export default meta;
type Story = StoryObj<typeof SecurityCheckSection>;

const state = {
  lastRunAt: new Date("2026-12-01T10:00:00Z"),
  lockfileHash: null,
  total: 0,
  counts: { low: 0, moderate: 0, high: 0, critical: 0 },
  errorMessage: null,
};
const base = { advisories: [], canCheck: true, checking: false, onCheck: () => {} };

/** Nothing found is one sentence, without an empty table below it. */
export const Clean: Story = { args: { ...base, state } };

export const NotCheckedYet: Story = { args: { ...base, state: { ...state, lastRunAt: null } } };

export const Found: Story = {
  args: {
    ...base,
    state: { ...state, total: 1, counts: { ...state.counts, high: 1 } },
    advisories: [
      {
        advisoryId: "1523",
        packageName: "lodash",
        severity: "high",
        title: "Prototype pollution in lodash",
        url: "https://example.com/advisory",
        vulnerableVersions: "<4.17.21",
        cvssScore: 7.4,
      },
    ],
  },
};
