import type { Meta, StoryObj } from "@storybook/react";
import { useState } from "react";
import { SystemChip } from "../../src/components/status/SystemChip";
import { KpiValue } from "../../src/components/status/KpiValue";
import { CountPill } from "../../src/components/status/CountPill";
import { FreshnessIndicator } from "../../src/components/status/FreshnessIndicator";
import { AppMark } from "../../src/components/AppMark";

const meta: Meta = {
  title: "Status/Primitives",
  tags: ["autodocs"],
};

export default meta;
type Story = StoryObj;

/** Glyph + mono system name + muted environment tag. */
export const SystemChips: Story = {
  render: () => (
    <div className="flex flex-col gap-2">
      <SystemChip name="payments-api" status="up" environment="prod" />
      <SystemChip name="search-indexer" status="degraded" environment="staging" />
      <SystemChip name="ledger-db" status="down" href="#" />
      <SystemChip name="mail-relay" status="maintenance" size="sm" />
    </div>
  ),
};

/** Big mono numbers with a muted unit; colour only together with a glyph. */
export const KpiValues: Story = {
  render: () => (
    <div className="flex flex-col gap-4">
      <KpiValue value="99.94" unit="%" />
      <KpiValue value="128" unit="ms" size="card" />
      <KpiValue value={3} status="down" />
      <KpiValue value="12" size="wall" />
    </div>
  ),
};

/** Problem counts read as a red outlined "1/4"; totals stay muted. */
export const CountPills: Story = {
  render: () => (
    <div className="flex items-center gap-3">
      <CountPill problems={1} total={4} />
      <CountPill problems={0} total={4} />
      <CountPill total={12} />
      <CountPill problems={2} />
    </div>
  ),
};

function FreshnessDemo() {
  const [paused, setPaused] = useState(false);
  const [updatedAt] = useState(() => new Date(Date.now() - 8000));
  const [pausedAt] = useState(() => new Date());
  return (
    <FreshnessIndicator
      mode={paused ? "paused" : "live"}
      updatedAt={updatedAt}
      pausedAt={pausedAt}
      onToggle={() => setPaused((p) => !p)}
    />
  );
}

/** Static mode square (no pulse) and a ticking "updated 8s ago". */
export const Freshness: Story = {
  render: () => (
    <div className="flex flex-col gap-2">
      <FreshnessDemo />
      <FreshnessIndicator mode="stale" updatedAt={new Date(Date.now() - 600_000)} />
      {/* A read of the page failed: never "Live", and a way to try it again. */}
      <FreshnessIndicator mode="failed" onRetry={() => {}} />
    </div>
  ),
};

/** The mark, plain and with the favicon status variants. */
export const AppMarks: Story = {
  render: () => (
    <div className="flex items-center gap-4">
      <AppMark size={32} title="Checkstack" />
      <AppMark size={32} status="degraded" />
      <AppMark size={32} status="down" />
      <AppMark size={32} status="maintenance" />
      <span className="text-lg font-bold text-foreground">Checkstack</span>
    </div>
  ),
};

/** Edge cases: huge numbers, long units, zero and a dash for "no data". */
export const KpiValueEdges: Story = {
  render: () => (
    <div className="flex flex-wrap items-baseline gap-6">
      <KpiValue size="kpi" value="0" unit="ms" />
      <KpiValue size="kpi" value="–" />
      <KpiValue size="kpi" value="12,345,678,901" unit="req" />
      <KpiValue size="card" value="99.987" unit="%" status="up" />
      <KpiValue size="card" value="0.004" unit="s" status="degraded" />
    </div>
  ),
};
