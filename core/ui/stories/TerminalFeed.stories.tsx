import type { Meta, StoryObj } from "@storybook/react";
import { TerminalFeed, type TerminalEntry } from "../src/components/TerminalFeed";

const meta: Meta<typeof TerminalFeed> = {
  title: "Components/Display/TerminalFeed",
  component: TerminalFeed,
  tags: ["autodocs"],
};

export default meta;
type Story = StoryObj<typeof TerminalFeed>;

const entries: TerminalEntry[] = [
  {
    id: "1",
    timestamp: new Date(),
    content: "Probe started for api.checkstack.io",
    tone: "info",
  },
  {
    id: "2",
    timestamp: new Date(),
    content: "200 OK in 42ms",
    tone: "success",
  },
  {
    id: "3",
    timestamp: new Date(),
    content: "Latency exceeds SLO threshold",
    tone: "warning",
    suffix: "p99 > 300ms",
  },
  {
    id: "4",
    timestamp: new Date(),
    content: "Probe failed: connection refused",
    tone: "danger",
  },
];

export const Default: Story = {
  args: {
    entries,
    title: "Probe activity",
    maxHeight: "300px",
  },
};
