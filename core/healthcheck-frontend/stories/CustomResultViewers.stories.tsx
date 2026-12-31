import type { Meta, StoryObj } from "@storybook/react";
import React, { useState } from "react";
import { Checkbox } from "@checkstack/ui";
import type { ResultViewerSlotContext } from "@checkstack/healthcheck-common";
import {
  DnsRecordsViewer,
  SqlResultGridViewer,
  TlsCertificateChainViewer,
} from "../src/components/result-viewers/CustomResultViewers";

/**
 * The built-in custom result viewers. A collector names one on its result
 * contract (`viewer`); the runs viewer and Test now render it, as a ranked
 * `ResultViewerSlot` filler, above the generic sections. Toggle pick mode to
 * see values turn into "add rule" buttons.
 */
const meta: Meta = {
  title: "Health checks/Custom result viewers",
  parameters: { layout: "padded" },
};
export default meta;
type Story = StoryObj;

const Harness: React.FC<{
  View: React.FC<ResultViewerSlotContext>;
  context: Omit<ResultViewerSlotContext, "mode" | "onPick">;
}> = ({ View, context }) => {
  const [pick, setPick] = useState(false);
  const [picked, setPicked] = useState<string>();
  return (
    <div className="max-w-2xl space-y-3">
      <div className="flex items-center gap-2 text-sm">
        <Checkbox id="pick-mode" checked={pick} onCheckedChange={setPick} />
        <label htmlFor="pick-mode">Pick mode</label>
      </div>
      <View
        {...context}
        mode={pick ? "pick" : "inspect"}
        onPick={({ path, value }) => setPicked(`${path} = ${JSON.stringify(value)}`)}
      />
      {picked && <p className="text-xs text-muted-foreground">Picked {picked}</p>}
    </div>
  );
};

export const TlsChain: Story = {
  render: () => (
    <Harness
      View={TlsCertificateChainViewer}
      context={{
        entryId: "e1",
        label: "Certificate",
        failingPaths: ["$.daysRemaining"],
        value: {
          subject: "api.example.com",
          issuer: "R11",
          validFrom: "2026-10-01",
          validTo: "2026-12-20",
          daysRemaining: 9,
          valid: true,
          chain: [
            { subject: "api.example.com", issuer: "R11", validTo: "2026-12-20" },
            { subject: "R11", issuer: "ISRG Root X1", validTo: "2027-03-12" },
            { subject: "ISRG Root X1", issuer: "ISRG Root X1", validTo: "2035-06-04" },
          ],
        },
      }}
    />
  ),
};

export const TlsLeafOnlyExpired: Story = {
  render: () => (
    <Harness
      View={TlsCertificateChainViewer}
      context={{
        entryId: "e1",
        label: "Certificate",
        failingPaths: ["$.valid"],
        value: { subject: "old.example.com", issuer: "old.example.com", daysRemaining: -3, valid: false, isSelfSigned: true },
      }}
    />
  ),
};

export const DnsRecords: Story = {
  render: () => (
    <Harness
      View={DnsRecordsViewer}
      context={{
        entryId: "e1",
        label: "DNS lookup",
        failingPaths: [],
        value: { recordType: "A", values: ["104.16.132.229", "104.16.133.229"], recordCount: 2, resolutionTimeMs: 14 },
      }}
    />
  ),
};

export const SqlGrid: Story = {
  render: () => (
    <Harness
      View={SqlResultGridViewer}
      context={{
        entryId: "e1",
        label: "Query",
        failingPaths: ["$.rowCount"],
        value: {
          rowCount: 3,
          executionTimeMs: 8,
          rows: [
            { id: 1, name: "orders", lag_seconds: 0 },
            { id: 2, name: "payments", lag_seconds: 41 },
            { id: 3, name: "audit", lag_seconds: null },
          ],
        },
      }}
    />
  ),
};
