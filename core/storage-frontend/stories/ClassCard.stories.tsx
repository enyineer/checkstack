import type { Meta, StoryObj } from "@storybook/react";
import type { AdapterInfo, MoveState } from "@checkstack/storage-common";
import { ClassCard } from "../src/components/ClassCard";

/** Where new files of one size go: whether that works, and the move of older files. */
const meta: Meta<typeof ClassCard> = {
  title: "Storage/Where files go",
  component: ClassCard,
  parameters: { layout: "padded" },
};
export default meta;
type Story = StoryObj<typeof ClassCard>;

const option = (overrides: Pick<AdapterInfo, "id" | "displayName" | "sizeClasses">): AdapterInfo => ({
  description: "",
  capabilities: {
    maxObjectBytes: overrides.sizeClasses.includes("large") ? null : 25 * 1024 * 1024,
    supportsMultipart: false,
    sharedAcrossPods: "yes",
    defaultFor: [],
  },
  requirements: [],
  pros: [],
  cons: [],
  storedSecretFields: [],
  configSchema: {},
  configured: true,
  ...overrides,
});

const adapters = [
  option({ id: "postgres", displayName: "PostgreSQL", sizeClasses: ["small"] }),
  option({ id: "local", displayName: "Local folder", sizeClasses: ["small", "large"] }),
  option({ id: "s3", displayName: "S3-compatible storage", sizeClasses: ["small", "large"] }),
];

const idle: MoveState = {
  sizeClass: "large",
  status: "idle",
  target: null,
  total: 0,
  moved: 0,
  missing: 0,
  missingObjects: [],
  bytesMoved: 0,
  error: null,
  startedAt: null,
  finishedAt: null,
};

const base = {
  adapters,
  move: idle,
  pending: { objects: 0, bytes: 0 },
  storedObjects: 0,
  canChange: true,
  busy: false,
  testing: false,
  onSelect: () => {},
  onMove: () => {},
  onSetup: () => {},
};

/** The state after the installation: large files need a decision. */
export const LargeFilesNotSetUp: Story = {
  args: {
    ...base,
    selection: { sizeClass: "large", adapterId: null, isDefault: false, state: "unconfigured" },
  },
};

/** After a change older files stay where they are until somebody moves them. */
export const OlderFilesSomewhereElse: Story = {
  args: {
    ...base,
    selection: { sizeClass: "large", adapterId: "s3", isDefault: false, state: "ready" },
    pending: { objects: 12, bytes: 3_400_000_000 },
    storedObjects: 14,
  },
};

/** A move with its progress. */
export const Moving: Story = {
  args: {
    ...OlderFilesSomewhereElse.args,
    move: { ...idle, status: "running", target: "s3", total: 12, moved: 5, bytesMoved: 1_200_000_000 },
  },
};

/** The plugin that holds the files is gone. */
export const NotInstalled: Story = {
  args: {
    ...base,
    selection: { sizeClass: "large", adapterId: "gone", isDefault: false, state: "missing-adapter" },
    storedObjects: 14,
  },
};
