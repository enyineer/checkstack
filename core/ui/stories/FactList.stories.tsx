import type { Meta, StoryObj } from "@storybook/react";
import { FactList } from "../src/components/FactList";

const meta: Meta<typeof FactList> = {
  title: "Components/Data/FactList",
  component: FactList,
  tags: ["autodocs"],
};

export default meta;
type Story = StoryObj<typeof FactList>;

export const Default: Story = {
  args: {
    facts: [
      { label: "Depth", value: 128 },
      { label: "Oldest job", value: "42s" },
      { label: "Queue", value: <code>healthcheck</code> },
    ],
  },
};

export const OptionalFacts: Story = {
  args: {
    facts: [
      { label: "Depth", value: 128 },
      false,
      undefined,
      null,
      { label: "Oldest job", value: "42s" },
    ],
  },
};
