import type { Meta, StoryObj } from "@storybook/react";
import { Disclosure } from "../src/components/Disclosure";

const meta: Meta<typeof Disclosure> = {
  title: "Components/Display/Disclosure",
  component: Disclosure,
  tags: ["autodocs"],
};

export default meta;
type Story = StoryObj<typeof Disclosure>;

export const Uncontrolled: Story = {
  render: () => (
    <Disclosure label="More options" summary="3 hidden fields">
      <p className="mt-2 text-sm text-muted-foreground">
        Rarely changed settings live here.
      </p>
    </Disclosure>
  ),
};

export const OpenByDefault: Story = {
  render: () => (
    <Disclosure label="Details" defaultOpen>
      <p className="mt-2 text-sm text-muted-foreground">
        Always has a way back to closed.
      </p>
    </Disclosure>
  ),
};
