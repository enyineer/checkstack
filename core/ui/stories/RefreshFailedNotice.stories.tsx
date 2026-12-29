import type { Meta, StoryObj } from "@storybook/react";
import { staticRead } from "@checkstack/frontend-api";
import { RefreshFailedNotice } from "../src/components/RefreshFailedNotice";

const meta: Meta<typeof RefreshFailedNotice> = {
  title: "Components/Feedback/RefreshFailedNotice",
  component: RefreshFailedNotice,
  tags: ["autodocs"],
};
export default meta;

type Story = StoryObj<typeof RefreshFailedNotice>;

export const Default: Story = {
  args: {
    read: staticRead({ state: "ready", data: {}, refreshError: new Error("backend down") }),
    resource: "this incident",
  },
};
