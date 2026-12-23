import type { Meta, StoryObj } from "@storybook/react";
import { DistributionBar } from "../../src/components/charts";
import { LowPowerScope } from "./LowPowerScope";
import { LightAndDarkPanes } from "../support/ThemePane";

const meta: Meta<typeof DistributionBar> = {
  title: "Charts/DistributionBar",
  component: DistributionBar,
  tags: ["autodocs"],
  parameters: { layout: "padded" },
};
export default meta;
type Story = StoryObj<typeof DistributionBar>;

const statusCodes = [
  { id: "200", label: "200", value: 1412 },
  { id: "301", label: "301", value: 122 },
  { id: "404", label: "404", value: 31 },
  { id: "500", label: "500", value: 4 },
];

export const StatusCodes: Story = {
  render: () => (
    <div className="max-w-xl">
      <DistributionBar
        slices={statusCodes}
        ariaLabel="HTTP status code distribution"
      />
    </div>
  ),
};

export const LongTailRollsUp: Story = {
  render: () => (
    <div className="max-w-xl">
      <DistributionBar
        slices={Array.from({ length: 12 }, (_, i) => ({
          id: `code-${i}`,
          label: `${200 + i * 25}`,
          value: Math.max(1, Math.round(500 / (i + 1))),
        }))}
        maxSlices={6}
        ariaLabel="Status distribution with a long tail"
      />
    </div>
  ),
};

/** No slices, and slices that are all zero: the same to a reader. */
export const Empty: Story = {
  render: () => (
    <div className="max-w-xl space-y-4">
      <DistributionBar slices={[]} ariaLabel="Status code distribution" />
      <DistributionBar
        slices={[
          { id: "a", label: "200", value: 0 },
          { id: "b", label: "500", value: 0 },
        ]}
        ariaLabel="No requests"
      />
    </div>
  ),
};

export const LightAndDark: Story = {
  render: () => (
    <LightAndDarkPanes>
      <DistributionBar
        slices={statusCodes}
        ariaLabel="HTTP status code distribution"
      />
    </LightAndDarkPanes>
  ),
};

export const SingleSlice: Story = {
  render: () => (
    <div className="max-w-xl">
      <DistributionBar
        slices={[{ id: "200", label: "200", value: 982 }]}
        ariaLabel="Everything is a 200"
      />
    </div>
  ),
};

/** A near-zero share stays listed in the legend. */
export const VeryLargeAndVerySmallShares: Story = {
  render: () => (
    <div className="max-w-xl">
      <DistributionBar
        slices={[
          { id: "200", label: "200", value: 48_000_000 },
          { id: "404", label: "404", value: 5200 },
          { id: "500", label: "500", value: 3 },
        ]}
        ariaLabel="Huge volume with a tiny error share"
      />
    </div>
  ),
};

/** 14 categories roll the tail up into "Other" instead of a rainbow. */
export const ManyCategories: Story = {
  render: () => (
    <div className="max-w-xl">
      <DistributionBar
        slices={Array.from({ length: 14 }, (_, i) => ({
          id: `region-${i}`,
          label: `eu-central-${i + 1}`,
          value: 900 - i * 55,
        }))}
        ariaLabel="Requests per region"
      />
    </div>
  ),
};

/** Long labels wrap in the legend and never overflow the card. */
export const LongLabels: Story = {
  render: () => (
    <div className="max-w-sm">
      <DistributionBar
        slices={[
          { id: "a", label: "checkout-service.internal.example.com:8443/healthz", value: 600 },
          { id: "b", label: "payments-gateway.internal.example.com:8443/healthz", value: 300 },
          { id: "c", label: "inventory.internal.example.com:8443/healthz", value: 100 },
        ]}
        ariaLabel="Probe targets"
      />
    </div>
  ),
};

export const LowPower: Story = {
  render: () => (
    <LowPowerScope>
      <div className="max-w-xl">
        <DistributionBar slices={statusCodes} ariaLabel="Status codes (reduced motion)" />
      </div>
    </LowPowerScope>
  ),
};
