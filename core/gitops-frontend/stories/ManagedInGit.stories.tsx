import type { Meta, StoryObj } from "@storybook/react";
import type { Provenance } from "@checkstack/gitops-common";
import { GitOpsLockBanner } from "../src/components/GitOpsLockBanner";
import { GitOpsSourceBadge } from "../src/components/GitOpsSourceBadge";

/** What a reader sees on something that a file in Git, or Backstage, owns. */
const meta: Meta = {
  title: "GitOps/Managed in Git",
  parameters: { layout: "padded" },
};
export default meta;
type Story = StoryObj;

const provenance: Provenance = {
  id: "p1",
  apiVersion: "checkstack.dev/v1",
  namespace: "checkstack.dev",
  kind: "System",
  entityName: "payments-api",
  entityId: "s1",
  providerId: "git",
  repository: "acme/platform",
  filePath: ".checkstack/systems/payments-api.yaml",
  sourceUrl: "https://git.example.com/acme/platform/payments-api.yaml",
  lastSyncHash: "h",
  status: "synced",
  errorMessage: null,
  warnings: [],
  lastSyncedAt: new Date("2026-01-01T00:00:00Z"),
  createdAt: new Date("2026-01-01T00:00:00Z"),
};

export const Banner: Story = {
  render: () => (
    <div className="space-y-4">
      <GitOpsLockBanner provenance={provenance} />
      <GitOpsLockBanner provenance={{ ...provenance, sourceUrl: null }} />
      <GitOpsLockBanner
        provenance={{
          ...provenance,
          repository: "backstage",
          filePath: "component:default/ledger-service",
          sourceUrl: "https://backstage.example.com/catalog/default/component/ledger-service",
        }}
      />
    </div>
  ),
};

/** Click the icon to see the repository, the file and the link. */
export const Badge: Story = {
  render: () => <GitOpsSourceBadge provenance={provenance} />,
};
