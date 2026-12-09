import type { Meta, StoryObj } from "@storybook/react";
import React from "react";
import { RequestWaterfall } from "../../src/components/charts";
import { sampleWaterfall } from "./sample-data";

const meta: Meta<typeof RequestWaterfall> = {
  title: "Charts/RequestWaterfall",
  component: RequestWaterfall,
  tags: ["autodocs"],
  parameters: { layout: "padded" },
};
export default meta;
type Story = StoryObj<typeof RequestWaterfall>;

export const WaitBottleneck: Story = {
  args: { phases: sampleWaterfall },
};

export const BalancedFastRequest: Story = {
  args: {
    phases: [
      { id: "dns", label: "DNS", durationMs: 8 },
      { id: "tcp", label: "TCP", durationMs: 14 },
      { id: "tls", label: "TLS", durationMs: 22 },
      { id: "req", label: "Request", durationMs: 3 },
      { id: "wait", label: "Wait (TTFB)", durationMs: 26 },
      { id: "transfer", label: "Transfer", durationMs: 9 },
    ],
  },
};

export const LightAndDark: Story = {
  render: () => (
    <div className="grid gap-4 sm:grid-cols-2">
      {(["light", "dark"] as const).map((theme) => (
        <div
          key={theme}
          className={`${theme} rounded-xl border bg-surface p-4 text-foreground`}
        >
          <p className="mb-3 text-xs font-semibold capitalize text-muted-foreground">
            {theme}
          </p>
          <RequestWaterfall phases={sampleWaterfall} />
        </div>
      ))}
    </div>
  ),
};

/** A single phase takes the whole bar. */
export const SinglePhase: Story = {
  args: { phases: [{ id: "wait", label: "Wait (TTFB)", durationMs: 180 }] },
};

/** Zero-duration phases (cached DNS, reused connection) stay listed without a bar. */
export const ZeroDurationPhases: Story = {
  args: {
    phases: [
      { id: "dns", label: "DNS", durationMs: 0 },
      { id: "tcp", label: "TCP", durationMs: 0 },
      { id: "tls", label: "TLS", durationMs: 0 },
      { id: "wait", label: "Wait (TTFB)", durationMs: 64 },
      { id: "transfer", label: "Transfer", durationMs: 12 },
    ],
  },
};

/** All phases zero: nothing to draw, the chart must not divide by zero. */
export const AllZero: Story = {
  args: {
    phases: [
      { id: "dns", label: "DNS", durationMs: 0 },
      { id: "wait", label: "Wait (TTFB)", durationMs: 0 },
    ],
  },
};

/** Multi-second request: a slow, timeout-bound probe with very large phases. */
export const VeryLargeDurations: Story = {
  args: {
    phases: [
      { id: "dns", label: "DNS", durationMs: 1200 },
      { id: "tcp", label: "TCP", durationMs: 3100 },
      { id: "tls", label: "TLS", durationMs: 2300 },
      { id: "wait", label: "Wait (TTFB)", durationMs: 28_000 },
      { id: "transfer", label: "Transfer", durationMs: 4100 },
    ],
  },
};

/** Sub-millisecond phases next to a long one: small phases stay visible. */
export const VerySmallPhases: Story = {
  args: {
    phases: [
      { id: "dns", label: "DNS", durationMs: 0.2 },
      { id: "tcp", label: "TCP", durationMs: 0.4 },
      { id: "req", label: "Request", durationMs: 0.1 },
      { id: "wait", label: "Wait (TTFB)", durationMs: 95 },
    ],
  },
};

/** A long custom phase label does not push the bar out of its row. */
export const LongPhaseLabels: Story = {
  args: {
    phases: [
      { id: "a", label: "Resolve checkout-service.internal.example.com via split-horizon DNS", durationMs: 40 },
      { id: "b", label: "Wait for first byte from the upstream payment provider", durationMs: 310 },
    ],
  },
};
