import type { Meta, StoryObj } from "@storybook/react";
import { Plus } from "lucide-react";
import { Subheading } from "../src/components/Subheading";
import { Button } from "../src/components/Button";

const meta: Meta<typeof Subheading> = {
  title: "Components/Display/Subheading",
  component: Subheading,
  tags: ["autodocs"],
  args: { children: "Request headers" },
};

export default meta;
type Story = StoryObj<typeof Subheading>;

export const Default: Story = {};

export const Label: Story = { args: { variant: "label", children: "Recurring", count: 3 } };

export const WithIconAndActions: Story = {
  render: () => (
    <Subheading
      icon={<Plus />}
      count={4}
      actions={
        <Button size="sm" variant="secondary">
          Add
        </Button>
      }
    >
      Assertions
    </Subheading>
  ),
};
