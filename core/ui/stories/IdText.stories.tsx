import type { Meta, StoryObj } from "@storybook/react";
import { IdText } from "../src/components/IdText";

const meta: Meta<typeof IdText> = {
  title: "Components/Data/IdText",
  component: IdText,
  tags: ["autodocs"],
};

export default meta;
type Story = StoryObj<typeof IdText>;

export const RequestId: Story = {
  render: () => (
    <p className="text-sm">
      Quote this request id when you contact support:{" "}
      <IdText value="4f0c8a52-6d0b-4c7e-9a43-2f5b1c8d9e10" />
    </p>
  ),
};

export const Key: Story = {
  render: () => (
    <p className="text-sm">
      Storage namespace <IdText value="healthcheck" kind="key" />
    </p>
  ),
};
