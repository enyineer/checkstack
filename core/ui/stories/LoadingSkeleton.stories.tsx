import type { Meta, StoryObj } from "@storybook/react";
import { LoadingSkeleton } from "../src/components/LoadingSkeleton";

const meta: Meta<typeof LoadingSkeleton> = {
  title: "Components/Feedback/LoadingSkeleton",
  component: LoadingSkeleton,
  tags: ["autodocs"],
};

export default meta;
type Story = StoryObj<typeof LoadingSkeleton>;

/** A list page. After three seconds every kind says "Still loading...". */
export const Table: Story = { args: { kind: "table" } };
export const Cards: Story = { args: { kind: "cards" } };
export const Detail: Story = { args: { kind: "detail" } };
export const Form: Story = { args: { kind: "form" } };
