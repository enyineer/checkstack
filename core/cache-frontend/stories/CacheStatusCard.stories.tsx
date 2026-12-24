import type { Meta, StoryObj } from "@storybook/react";
import { CacheStatusCard } from "../src/components/CacheStatusCard";
import { MISSING_CACHE, cacheNotice } from "../src/components/cacheWording.logic";

/**
 * The top of the cache settings: one state, the figures the cache can give and
 * at most one box.
 */
const meta: Meta<typeof CacheStatusCard> = {
  title: "Cache/Status",
  component: CacheStatusCard,
  parameters: { layout: "padded" },
};
export default meta;
type Story = StoryObj<typeof CacheStatusCard>;

const own = { distributed: false, persistent: false, stats: true, listEntries: true };

/** The cache in the memory of the server: fine for one server. */
export const InMemory: Story = {
  args: {
    backendName: "In-memory cache",
    stats: {
      pluginId: "memory",
      keyCount: 1234,
      sizeBytes: 2_100_000,
      hits: 912,
      misses: 88,
      scope: "instance",
    },
    notice: cacheNotice({ capabilities: own, unavailableReason: undefined }),
    onRetry: () => {},
  },
};

/** A shared cache that reports no figures shows no row of hyphens. */
export const SharedWithoutNumbers: Story = {
  args: {
    backendName: "Redis cache",
    stats: {
      pluginId: "redis",
      keyCount: null,
      sizeBytes: null,
      hits: null,
      misses: null,
      scope: "cluster",
    },
    notice: undefined,
    onRetry: () => {},
  },
};

/** The plugin of the chosen cache is gone. */
export const NotWorking: Story = {
  args: {
    backendName: MISSING_CACHE,
    stats: undefined,
    notice: cacheNotice({
      capabilities: undefined,
      unavailableReason: "The active cache backend 'acme.disk' is not installed.",
    }),
    onRetry: () => {},
  },
};
