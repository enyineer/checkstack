import type { Meta, StoryObj } from "@storybook/react";
import { registerDisplayNameNamespace } from "@checkstack/frontend-api/host";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { DefinitionName } from "../src/components/DefinitionName";

registerDisplayNameNamespace({
  pluginId: "storybook",
  def: {
    namespace: "story-collector",
    noun: "collector",
    resolve: async ({ ids }) =>
      Object.fromEntries(
        ids.filter((id) => id === "demo.metric-window").map((id) => [id, "Metric window"]),
      ),
  },
});

const meta: Meta<typeof DefinitionName> = {
  title: "Components/Data/DefinitionName",
  component: DefinitionName,
  tags: ["autodocs"],
  decorators: [
    (Story) => (
      <QueryClientProvider client={new QueryClient()}>
        <Story />
      </QueryClientProvider>
    ),
  ],
};

export default meta;
type Story = StoryObj<typeof DefinitionName>;

/** A registered id shows its plugin-defined display name; the raw id is only a hover tooltip. */
export const Known: Story = {
  args: { namespace: "story-collector", id: "demo.metric-window" },
};

/** An id that no longer exists reads "Unknown {noun}", never the raw id. */
export const Unknown: Story = {
  args: { namespace: "story-collector", id: "uninstalled.thing" },
};

/** A label stored when the record was written wins over the registry. */
export const Saved: Story = {
  args: { namespace: "story-collector", id: "demo.metric-window", saved: "Metric window (as saved)" },
};
