import type { Meta, StoryObj } from "@storybook/react";
import { useState } from "react";
import { TabPanel, Tabs, type TabItem } from "../src/components/Tabs";

const meta: Meta<typeof Tabs> = {
  title: "Components/Navigation/Tabs",
  component: Tabs,
  tags: ["autodocs"],
};

export default meta;
type Story = StoryObj<typeof Tabs>;

const items: TabItem[] = [
  { id: "overview", label: "Overview" },
  { id: "history", label: "History" },
  { id: "config", label: "Configuration" },
];

const InteractiveTabs = () => {
  const [active, setActive] = useState("overview");
  return (
    <div className="space-y-4">
      <Tabs items={items} value={active} onValueChange={setActive} />
      <TabPanel id="overview" activeTab={active}>
        <p className="text-sm text-muted-foreground">Overview content.</p>
      </TabPanel>
      <TabPanel id="history" activeTab={active}>
        <p className="text-sm text-muted-foreground">History content.</p>
      </TabPanel>
      <TabPanel id="config" activeTab={active}>
        <p className="text-sm text-muted-foreground">Configuration content.</p>
      </TabPanel>
    </div>
  );
};

export const Basic: Story = {
  render: () => <InteractiveTabs />,
};

const manyItems: TabItem[] = [
  { id: "window", label: "Window metrics" },
  { id: "post", label: "schwifty POST /api/trpc/[trpc] latency", count: { problems: 1 } },
  { id: "get", label: "schwifty GET /api/trpc/[trpc] latency" },
  { id: "put", label: "schwifty PUT /api/trpc/[trpc] latency" },
  { id: "delete", label: "schwifty DELETE /api/trpc/[trpc] latency" },
];

const OverflowingTabs = () => {
  const [active, setActive] = useState("post");
  return (
    <div className="w-full max-w-[560px] rounded-lg border border-border bg-card p-3">
      <Tabs items={manyItems} value={active} onValueChange={setActive} />
    </div>
  );
};

/**
 * More tabs than fit: chevrons appear at a hidden end, and the mouse wheel
 * scrolls the strip sideways.
 */
export const Overflowing: Story = {
  render: () => <OverflowingTabs />,
};

const countedItems: TabItem[] = [
  { id: "logs", label: "Logs", count: { problems: 54, problemWord: "errors" } },
  { id: "metrics", label: "Metrics", count: { total: 128, totalNoun: "metrics" } },
  { id: "traces", label: "Traces", count: { problems: 3, problemWord: "failed" } },
  { id: "checks", label: "Checks", count: { problems: 3, total: 31 } },
];

const CountedTabs = () => {
  const [active, setActive] = useState("logs");
  return <Tabs items={countedItems} value={active} onValueChange={setActive} />;
};

/** A count of problems says what it counts: "54 errors", not "54/9201". */
export const ProblemWords: Story = { render: () => <CountedTabs /> };

/** The same tabs on a phone. */
export const ProblemWordsPhone: Story = {
  render: () => <CountedTabs />,
  globals: { viewport: { value: "phone" } },
};
