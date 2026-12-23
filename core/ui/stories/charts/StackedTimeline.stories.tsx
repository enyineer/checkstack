import type { Meta, StoryObj } from "@storybook/react";
import { StackedTimeline } from "../../src/components/charts";
import { dailyStatusBuckets, stackedStatusBuckets } from "./sample-data";
import { LowPowerScope } from "./LowPowerScope";
import { LightAndDarkPanes } from "../support/ThemePane";

const meta: Meta<typeof StackedTimeline> = {
  title: "Charts/StackedTimeline",
  component: StackedTimeline,
  tags: ["autodocs"],
  parameters: { layout: "padded" },
};
export default meta;
type Story = StoryObj<typeof StackedTimeline>;

const healthyDay = stackedStatusBuckets({ buckets: 48 });
const roughDay = stackedStatusBuckets({ buckets: 48, seed: 11, incidentAt: 30 });

export const MostlyHealthy: Story = {
  render: () => (
    <div className="max-w-2xl">
      <StackedTimeline unit="run"
        buckets={healthyDay}
        ariaLabel="Run status distribution over the last 24 hours"
      />
    </div>
  ),
};

export const WithIncident: Story = {
  render: () => (
    <div className="max-w-2xl">
      <StackedTimeline unit="run"
        buckets={roughDay}
        ariaLabel="Run status distribution over the last 24 hours"
      />
    </div>
  ),
};

export const PassFail: Story = {
  render: () => (
    <div className="max-w-2xl">
      <StackedTimeline unit="run"
        buckets={roughDay.map((b) => ({
          ...b,
          counts: {
            ok: (b.counts.ok ?? 0) + (b.counts.warn ?? 0),
            down: b.counts.down,
          },
        }))}
        toneLabels={{ ok: "Passed", down: "Failed" }}
        ariaLabel="Assertion pass/fail counts over the last 24 hours"
      />
    </div>
  ),
};

export const Downsampled: Story = {
  render: () => (
    <div className="max-w-2xl">
      <StackedTimeline unit="run"
        buckets={stackedStatusBuckets({ buckets: 300, seed: 4, incidentAt: 220 })}
        maxBars={60}
        ariaLabel="Run status distribution, downsampled from 300 buckets"
      />
    </div>
  ),
};

/** No buckets, and buckets without a run: the same to a reader. */
export const Empty: Story = {
  render: () => (
    <div className="max-w-2xl space-y-4">
      <StackedTimeline unit="run" buckets={[]} ariaLabel="Run status distribution" />
      <StackedTimeline
        unit="run"
        buckets={stackedStatusBuckets({ buckets: 12 }).map((bucket) => ({
          ...bucket,
          counts: { ok: 0, warn: 0, down: 0 },
        }))}
        ariaLabel="No runs"
      />
    </div>
  ),
};

export const LightAndDark: Story = {
  render: () => (
    <LightAndDarkPanes>
      <StackedTimeline unit="run"
        buckets={roughDay}
        ariaLabel="Run status distribution over the last 24 hours"
      />
    </LightAndDarkPanes>
  ),
};

/** One bucket only: a single bar and no tick-label collisions. */
export const SingleBucket: Story = {
  render: () => (
    <div className="max-w-2xl">
      <StackedTimeline unit="run"
        buckets={stackedStatusBuckets({ buckets: 1 })}
        ariaLabel="A single bucket"
      />
    </div>
  ),
};

/** One bar per day: tick labels are dates and the tooltip title is the date. */
export const DailyBuckets: Story = {
  render: () => (
    <div className="max-w-2xl">
      <StackedTimeline unit="run"
        buckets={dailyStatusBuckets()}
        ariaLabel="Daily run status over the last 30 days"
      />
    </div>
  ),
};

/** Very large counts (millions per bucket) still scale to the busiest bar. */
export const VeryLargeCounts: Story = {
  render: () => (
    <div className="max-w-2xl">
      <StackedTimeline unit="run"
        buckets={stackedStatusBuckets({ buckets: 48, incidentAt: 20 }).map((b) => ({
          ...b,
          counts: {
            ok: (b.counts.ok ?? 0) * 90_000,
            warn: (b.counts.warn ?? 0) * 90_000,
            down: (b.counts.down ?? 0) * 90_000,
          },
        }))}
        ariaLabel="Millions of runs per bucket"
      />
    </div>
  ),
};

/** A tiny bucket next to a huge one keeps a visible sliver. */
export const TinyNextToHuge: Story = {
  render: () => (
    <div className="max-w-2xl">
      <StackedTimeline unit="run"
        buckets={[
          { start: 0, end: 3_600_000, counts: { ok: 10_000 } },
          { start: 3_600_000, end: 7_200_000, counts: { ok: 1 } },
          { start: 7_200_000, end: 10_800_000, counts: { ok: 9000, down: 1 } },
        ]}
        ariaLabel="Uneven volume"
      />
    </div>
  ),
};

/** All four layers present, with custom wording (log severity instead of health). */
export const AllLayersCustomLabels: Story = {
  render: () => (
    <div className="max-w-2xl">
      <StackedTimeline unit="run"
        buckets={stackedStatusBuckets({ buckets: 40, incidentAt: 18 }).map((b, i) => ({
          ...b,
          counts: { ...b.counts, unknown: i % 5 === 0 ? 3 : 0 },
        }))}
        toneLabels={{ ok: "Info", warn: "Warnings", down: "Errors", unknown: "Unclassified" }}
        ariaLabel="Log severity"
      />
    </div>
  ),
};

export const LowPower: Story = {
  render: () => (
    <LowPowerScope>
      <div className="max-w-2xl">
        <StackedTimeline unit="run" buckets={roughDay} ariaLabel="Run status (reduced motion)" />
      </div>
    </LowPowerScope>
  ),
};
