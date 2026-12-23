import type { Meta, StoryObj } from "@storybook/react";
import type { StatusKind } from "@checkstack/common";
import {
  HeartbeatAxis,
  HeartbeatStrip,
  type HeartbeatBucket,
} from "../../src/components/status/HeartbeatStrip";

const meta: Meta<typeof HeartbeatStrip> = {
  title: "Status/HeartbeatStrip",
  component: HeartbeatStrip,
  tags: ["autodocs"],
};

export default meta;
type Story = StoryObj<typeof HeartbeatStrip>;

const HOUR = 3_600_000;
const END = new Date("2026-06-01T12:00:00Z").getTime();

function day({ overrides }: { overrides: Record<number, StatusKind> }): HeartbeatBucket[] {
  return Array.from({ length: 96 }, (_, i) => ({
    status: overrides[i] ?? "up",
    start: new Date(END - (96 - i) * (HOUR / 4)),
    end: new Date(END - (95 - i) * (HOUR / 4)),
  }));
}

/** Status as tick height: up short, degraded mid, down full, maintenance hatched. */
export const Last24Hours: Story = {
  args: {
    ariaLabel: "24 h",
    axis: "auto",
    buckets: day({
      overrides: {
        10: "degraded",
        11: "degraded",
        40: "down",
        41: "down",
        42: "degraded",
        60: "maintenance",
        61: "maintenance",
        62: "maintenance",
        80: "nodata",
        81: "nodata",
      },
    }),
  },
  render: (args) => (
    <div className="w-full max-w-[480px]">
      <HeartbeatStrip {...args} />
    </div>
  ),
};

export const AllUp: Story = {
  args: { ariaLabel: "24 h", axis: "auto", buckets: day({ overrides: {} }) },
  render: (args) => (
    <div className="w-full max-w-[480px]">
      <HeartbeatStrip {...args} />
    </div>
  ),
};

export const CompactRow: Story = {
  args: {
    ariaLabel: "Recent runs",
    height: 16,
    buckets: Array.from({ length: 25 }, (_, i): HeartbeatBucket => ({
      status: i === 18 ? "down" : i > 21 ? "nodata" : "up",
    })),
  },
  render: (args) => (
    <div className="w-[88px]">
      <HeartbeatStrip {...args} />
    </div>
  ),
};

/** Axis row on its own: labels positioned along the strip, 0 = oldest, 1 = now. */
export const AxisOnly: Story = {
  args: { ariaLabel: "24 h", buckets: day({ overrides: {} }) },
  render: (args) => (
    <div className="w-full max-w-[480px]">
      <HeartbeatStrip {...args} />
      <HeartbeatAxis
        ticks={[
          { at: 0, label: "24 h ago" },
          { at: 0.5, label: "12 h" },
          { at: 1, label: "now" },
        ]}
      />
    </div>
  ),
};

/** No buckets yet: the strip renders an honest empty track, not nothing. */
export const Empty: Story = {
  args: { ariaLabel: "No runs yet", buckets: [] },
  render: (args) => (
    <div className="w-full max-w-[480px]">
      <HeartbeatStrip {...args} />
    </div>
  ),
};

export const SingleBucket: Story = {
  args: { ariaLabel: "One run", buckets: [{ status: "up" }] },
  render: (args) => (
    <div className="w-full max-w-[480px]">
      <HeartbeatStrip {...args} />
    </div>
  ),
};

/** Every bucket down, and every bucket without data: both must stay legible. */
export const AllDownAndAllNoData: Story = {
  render: () => (
    <div className="w-full max-w-[480px] space-y-3">
      <HeartbeatStrip
        ariaLabel="All down"
        buckets={Array.from({ length: 96 }, (): HeartbeatBucket => ({ status: "down" }))}
      />
      <HeartbeatStrip
        ariaLabel="All no data"
        buckets={Array.from({ length: 96 }, (): HeartbeatBucket => ({ status: "nodata" }))}
      />
    </div>
  ),
};

/** 1 000 buckets in 480 px: dense strips must not overflow or blur into one colour. */
export const VeryManyBuckets: Story = {
  render: () => (
    <div className="w-full max-w-[480px]">
      <HeartbeatStrip
        ariaLabel="1000 runs"
        buckets={Array.from({ length: 1000 }, (_, i): HeartbeatBucket => ({
          status: i % 97 === 0 ? "down" : i % 41 === 0 ? "degraded" : "up",
        }))}
      />
    </div>
  ),
};

/** 0, 1, 90 and 1000 buckets in 240 px: always something to see, and the worst wins. */
export const AnyNumberOfBucketsNarrow: Story = {
  render: () => (
    <div className="w-[240px] space-y-3">
      {[0, 1, 90, 1000].map((count) => (
        <HeartbeatStrip
          key={count}
          ariaLabel={`${count} buckets`}
          buckets={Array.from({ length: count }, (_, i) => ({
            status: i === 500 || i === 45 ? ("down" as const) : ("up" as const),
            start: new Date(END - (count - i) * 60_000),
            end: new Date(END - (count - i - 1) * 60_000),
          }))}
        />
      ))}
    </div>
  ),
};
