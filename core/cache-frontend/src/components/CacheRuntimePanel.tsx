import { useState } from "react";
import { readyData, usePluginClient, useText } from "@checkstack/frontend-api";
import { CacheApi } from "@checkstack/cache-common";
import {
  Card,
  CardContent,
  CardDescription,
  CardHeader,
  CardTitle,
  InstanceScopeBanner,
  SegmentedControl,
  formatBytes,
  formatNumber,
  QueryErrorState,
} from "@checkstack/ui";
import {
  Activity,
  CheckCircle2,
  Database,
  HardDrive,
  Target,
} from "lucide-react";
import { HitRateHero, SupportingTile } from "./CacheRuntimeStats";
import { CacheEntriesTable } from "./CacheEntriesTable";
import { cacheBackendName } from "./cacheDisplay.logic";

const REFRESH_INTERVAL_MS = 5000;

type SortBy = "biggest" | "newest";

const formatCount = (n: number | null | undefined) =>
  n === null || n === undefined ? "—" : formatNumber(n);

const formatSize = (n: number | null | undefined) =>
  n === null || n === undefined ? "—" : formatBytes(n);

const formatHitRate = (
  hits: number | null | undefined,
  misses: number | null | undefined,
) => {
  if (hits === null || hits === undefined) return "—";
  if (misses === null || misses === undefined) return "—";
  const total = hits + misses;
  if (total === 0) return "—";
  return `${((hits / total) * 100).toFixed(1)}%`;
};

const SUB_TABS = [
  { id: "biggest", label: "Biggest" },
  { id: "newest", label: "Newest" },
] as const;

/**
 * Cache runtime panel. A number-led hit-rate hero plus supporting counts on
 * top, then a paginated table of keys sorted by size or recency. Values are
 * never returned (PII risk).
 */
export const CacheRuntimePanel = () => {
  const cacheClient = usePluginClient(CacheApi);
  const text = useText();
  const stats = cacheClient.getRuntimeStats.useGatedQuery(undefined, {
    refetchInterval: REFRESH_INTERVAL_MS,
  });
  const data = readyData(stats);
  const backends = readyData(cacheClient.getPlugins.useGatedQuery());
  const isLoading = stats.state === "loading";
  const [sortBy, setSortBy] = useState<SortBy>("biggest");

  return (
    <div className="space-y-4">
      <InstanceScopeBanner
        scope={data?.scope ?? "instance"}
        subject="Cache"
        recommendation="Switch to a clustered cache (e.g. Redis) for cluster-wide visibility."
      />

      <Card>
        <CardHeader>
          <CardTitle className="flex items-center gap-2">
            <Activity className="h-5 w-5" />
            Cache runtime
          </CardTitle>
          <CardDescription>
            {data?.pluginId && backends ? (
              <>
                Active backend:{" "}
                {cacheBackendName({ id: data.pluginId, backends, text })}. Refreshes
                every {REFRESH_INTERVAL_MS / 1000}s. Backends that can&apos;t
                report a metric cheaply show &quot;—&quot;.
              </>
            ) : (
              <>Refreshes every {REFRESH_INTERVAL_MS / 1000}s.</>
            )}
          </CardDescription>
        </CardHeader>
        <CardContent className="space-y-6">
          {stats.state === "error" ? (
            <QueryErrorState
              compact
              error={stats.error}
              resource="cache stats"
              onRetry={() => void stats.refetch()}
            />
          ) : (
            <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
              <HitRateHero
                value={
                  isLoading ? "…" : formatHitRate(data?.hits, data?.misses)
                }
                icon={Target}
              />
              <SupportingTile
                label="Keys"
                value={isLoading ? "…" : formatCount(data?.keyCount)}
                icon={Database}
              />
              <SupportingTile
                label="Memory"
                value={isLoading ? "…" : formatSize(data?.sizeBytes)}
                icon={HardDrive}
              />
              <SupportingTile
                label="Hits"
                value={isLoading ? "…" : formatCount(data?.hits)}
                icon={CheckCircle2}
              />
            </div>
          )}

          <div className="space-y-3">
            {/* A segmented control, not tabs: see the queue panel. */}
            <SegmentedControl
              ariaLabel="Sort entries"
              options={SUB_TABS.map((t) => ({ value: t.id, label: t.label }))}
              value={sortBy}
              onValueChange={(id) => setSortBy(id as SortBy)}
            />
            <CacheEntriesTable sortBy={sortBy} />
          </div>
        </CardContent>
      </Card>
    </div>
  );
};
