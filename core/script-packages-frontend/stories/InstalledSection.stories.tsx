import type { Meta, StoryObj } from "@storybook/react";
import { InstalledSection } from "../src/components/InstalledSection";

/** Whether the allowed packages are installed. */
const meta: Meta<typeof InstalledSection> = {
  title: "Script packages/Installed",
  component: InstalledSection,
  parameters: { layout: "padded" },
};
export default meta;
type Story = StoryObj<typeof InstalledSection>;

const state = {
  status: "ready" as const,
  lockfileHash: "abc",
  manifest: [],
  totalSizeBytes: 12_400_000,
  lastInstalledAt: new Date("2026-12-01T10:00:00Z"),
  errorMessage: null,
};
const base = {
  sizeLimit: { warnBytes: 150 * 1024 * 1024, blockBytes: 300 * 1024 * 1024 },
  canInstall: true,
  installing: false,
  onInstall: () => {},
};

export const Ready: Story = { args: { ...base, state } };

/** A package was added, nothing is installed yet. */
export const NotInstalledYet: Story = {
  args: { ...base, state: { ...state, status: "idle", totalSizeBytes: 0, lastInstalledAt: null } },
};

export const Large: Story = {
  args: { ...base, state: { ...state, totalSizeBytes: 200 * 1024 * 1024 } },
};

export const Failed: Story = {
  args: {
    ...base,
    state: {
      ...state,
      status: "error",
      errorMessage: "The packages need 400 MB, but the size limit is 300 MB. Remove packages or raise the limit.",
    },
  },
};
