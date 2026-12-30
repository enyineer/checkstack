import { formatDuration } from "@checkstack/common";
import { useState } from "react";
import { readyData, usePluginClient } from "@checkstack/frontend-api";
import { CacheApi, type CacheEntrySummaryDto } from "@checkstack/cache-common";
import {
  Pagination,
  DataTable,
  type ListColumns,
  formatBytes,
  QueryErrorState,
  Spinner,
  NO_VALUE,
  useStepBackFromEmptyPage,
} from "@checkstack/ui";
import { maxByteSize, sizeBarWidthPercent } from "./cacheDisplay.logic";

const REFRESH_INTERVAL_MS = 5000;
const PAGE_SIZE = 25;

type SortBy = "biggest" | "newest";

const formatSize = (n: number | null | undefined) =>
  n === null || n === undefined ? NO_VALUE : formatBytes(n);

const formatExpiry = (expiresAt: Date | null | undefined) => {
  if (!expiresAt) return "never";
  const ms = expiresAt.getTime() - Date.now();
  if (ms <= 0) return "now";
  return formatDuration({ ms, style: "compact", smallest: "s", maxParts: 1 });
};

export const CacheEntriesTable = ({ sortBy }: { sortBy: SortBy }) => {
  const cacheClient = usePluginClient(CacheApi);
  const [page, setPage] = useState(1);
  const offset = (page - 1) * PAGE_SIZE;

  const entries = cacheClient.listEntries.useGatedQuery(
    { offset, limit: PAGE_SIZE, sortBy },
    { refetchInterval: REFRESH_INTERVAL_MS },
  );

  const ready = readyData(entries);
  useStepBackFromEmptyPage({
    isEmptyLaterPage: page > 1 && ready?.supported === true && ready.items.length === 0,
    page,
    total: ready?.total ?? null,
    pageSize: PAGE_SIZE,
    onPageChange: setPage,
  });

  if (entries.state === "denied" || entries.state === "idle") return null;
  if (entries.state === "error") {
    return (
      <QueryErrorState
        compact
        error={entries.error}
        resource="cache entries"
        onRetry={() => void entries.refetch()}
      />
    );
  }
  if (entries.state === "loading") {
    return <Spinner label="Loading…" />;
  }
  const data = entries.data;
  if (!data.supported) {
    return (
      <p className="text-sm text-muted-foreground">
        This cache cannot list its entries.
      </p>
    );
  }
  if (data.items.length === 0 && page === 1) {
    return <p className="text-sm text-muted-foreground">The cache is empty.</p>;
  }

  const totalPages =
    data.total === null
      ? data.hasMore
        ? page + 1
        : page
      : Math.max(1, Math.ceil(data.total / PAGE_SIZE));

  const showSizeBar = sortBy === "biggest";
  const pageMaxBytes = maxByteSize({ entries: data.items });

  const columns: ListColumns<CacheEntrySummaryDto> = {
    name: {
      id: "key",
      text: (entry) => entry.key,
      identifier: true,
    },
    facts: [
      {
        id: "size",
        header: "Size",
        priority: "high",
        card: true,
        width: "8rem",
        numeric: true,
        sortValue: (entry) => entry.byteSize,
        cell: (entry) => {
          const barWidth = showSizeBar
            ? sizeBarWidthPercent({
                byteSize: entry.byteSize,
                maxByteSize: pageMaxBytes,
              })
            : null;
          return (
            <span className="relative block">
              {barWidth !== null && (
                <span
                  className="absolute inset-y-0 right-0 rounded-sm bg-border/60"
                  style={{ width: `${barWidth}%` }}
                  aria-hidden
                />
              )}
              <span className="relative">{formatSize(entry.byteSize)}</span>
            </span>
          );
        },
      },
      {
        id: "expires",
        header: "Expires in",
        priority: "high",
        card: true,
        width: "8rem",
        numeric: true,
        sortValue: (entry) => (entry.expiresAt ? entry.expiresAt.getTime() : undefined),
        cell: (entry) => formatExpiry(entry.expiresAt),
      },
    ],
  };

  return (
    <div className="space-y-3">
      {/* No own surface: the enclosing Advanced card provides it. */}
      <DataTable
        noun={{ singular: "entry", plural: "entries" }}
        data={data.items}
        columns={columns}
        getRowId={(entry) => entry.key}
        surface={false}
        sortable={false}
      />
      <Pagination
        noun={{ singular: "entry", plural: "entries" }}
        page={page}
        totalPages={totalPages}
        onPageChange={setPage}
        total={data.total ?? undefined}
        showTotal={data.total !== null}
      />
    </div>
  );
};
