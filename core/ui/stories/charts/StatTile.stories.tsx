import type { Meta, StoryObj } from "@storybook/react";
import React, { useState } from "react";
import {
  StackedTimeline,
  StatTile,
  TimeSeriesChart,
} from "../../src/components/charts";
import {
  latencySeries,
  sparkValues,
  stackedStatusBuckets,
} from "./sample-data";
import { LowPowerScope } from "./LowPowerScope";
import { LightAndDarkPanes } from "../support/ThemePane";

const meta: Meta<typeof StatTile> = {
  title: "Charts/StatTile",
  component: StatTile,
  tags: ["autodocs"],
  parameters: { layout: "padded" },
};
export default meta;
type Story = StoryObj<typeof StatTile>;

const spark = sparkValues({ points: 30, base: 140, jitter: 15 });

export const Basic: Story = {
  args: {
    label: "Response time",
    value: "142 ms",
    sparkline: {
      values: spark,
      ariaLabel: "Response time over the last 30 buckets",
    },
  },
};

export const WithDelta: Story = {
  render: () => (
    <div className="grid max-w-2xl gap-3 sm:grid-cols-2">
      <StatTile
        label="Response time"
        value="142 ms"
        delta={{ text: "+12 ms", direction: "up", tone: "danger" }}
        sparkline={{ values: spark, ariaLabel: "Response time trend" }}
      />
      <StatTile
        label="Success rate"
        value="99.4%"
        tone="success"
        delta={{ text: "+0.3%", direction: "up", tone: "success" }}
        sparkline={{
          values: sparkValues({ points: 30, base: 99, jitter: 1, drift: 0 }),
          tone: "success",
          ariaLabel: "Success rate trend",
        }}
      />
    </div>
  ),
};

export const Tones: Story = {
  render: () => (
    <div className="grid max-w-3xl gap-3 sm:grid-cols-3">
      <StatTile label="Certificate Validity" value="42 days" tone="success" />
      <StatTile label="Queue Depth" value="17" tone="warning" />
      <StatTile label="Failing Assertions" value="2" tone="danger" />
    </div>
  ),
};

const ExpandableDemo: React.FC = () => {
  const [expanded, setExpanded] = useState(false);
  return (
    <div className="max-w-md">
      <StatTile
        label="Response time"
        value="142 ms"
        hoverTitle="healthcheck.http:responseTime · instance #1"
        sparkline={{ values: spark, ariaLabel: "Response time trend" }}
        expanded={expanded}
        onExpandedChange={setExpanded}
      >
        <TimeSeriesChart
          primary={{
            id: "rt",
            label: "Response time",
            points: latencySeries(),
          }}
          height={160}
          formatY={(v) => `${Math.round(v)} ms`}
        />
      </StatTile>
    </div>
  );
};

export const Expandable: Story = {
  render: () => <ExpandableDemo />,
};

const ExpandedTimelineDemo: React.FC = () => {
  const [expanded, setExpanded] = useState(true);
  return (
    <div className="max-w-md">
      <StatTile
        label="Assertion: statusCode equals 200"
        value="97% pass"
        tone="warning"
        expanded={expanded}
        onExpandedChange={setExpanded}
      >
        <StackedTimeline unit="run"
          buckets={stackedStatusBuckets({ buckets: 48, incidentAt: 30 }).map(
            (b) => ({
              ...b,
              counts: {
                success: (b.counts.success ?? 0) + (b.counts.warning ?? 0),
                danger: b.counts.danger,
              },
            }),
          )}
          toneLabels={{ success: "Passed", danger: "Failed" }}
          height={72}
          ariaLabel="Assertion pass/fail over the last 24 hours"
        />
      </StatTile>
    </div>
  );
};

export const ExpandedPassFail: Story = {
  render: () => <ExpandedTimelineDemo />,
};

export const LightAndDark: Story = {
  render: () => (
    <LightAndDarkPanes>
      <StatTile
        label="Response time"
        value="142 ms"
        delta={{ text: "+12 ms", direction: "up", tone: "danger" }}
        sparkline={{ values: spark, ariaLabel: "Response time trend" }}
      />
    </LightAndDarkPanes>
  ),
};

/** A long label truncates (with the full text on hover); a huge value wraps rather than overflowing. */
export const LongLabelAndHugeValue: Story = {
  render: () => (
    <div className="w-60">
      <StatTile
        label="checkout-service.orders.line-items.p99.responseTimeMilliseconds"
        value="12,345,678,901 ms"
        hoverTitle="the full metric id"
        sparkline={{ values: spark, ariaLabel: "trend" }}
      />
    </div>
  ),
};

/** No data yet: the sparkline is simply absent and the value reads as a dash. */
export const NoDataYet: Story = {
  args: { label: "Response time", value: "–", tone: "muted" },
};

/** A sparkline with a single sample draws a dot, an all-zero one a flat line. */
export const SingleSampleAndAllZero: Story = {
  render: () => (
    <div className="grid max-w-md gap-3 sm:grid-cols-2">
      <StatTile
        label="Errors (1 sample)"
        value="0"
        sparkline={{ values: [0], ariaLabel: "one sample" }}
      />
      <StatTile
        label="Errors (all zero)"
        value="0"
        tone="success"
        sparkline={{ values: [0, 0, 0, 0, 0], tone: "success", ariaLabel: "all zero" }}
      />
    </div>
  ),
};

/** Reduced motion: no chevron rotation, no expand animation. */
export const LowPower: Story = {
  render: () => (
    <LowPowerScope>
      <ExpandableDemo />
    </LowPowerScope>
  ),
};

/** Inside a card that is already there: no frame, and a line on what it means. */
export const PlainWithNote: Story = {
  render: () => (
    <div className="grid max-w-2xl grid-cols-2 gap-4 rounded-lg border border-border bg-card p-4 sm:grid-cols-3">
      <StatTile variant="plain" label="Waiting" value={12} note="Oldest: 3 minutes" />
      <StatTile variant="plain" label="Failed" value={2} tone="danger" note="In the last 24 hours" />
      <StatTile variant="plain" label="Success rate" value="99.4%" />
    </div>
  ),
};
