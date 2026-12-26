import React, { useMemo, useRef } from "react";
import { mapRead, staticRead, type GatedRead } from "@checkstack/frontend-api";
import {
  applyLegend,
  type DataFrame,
  type DataSourceQueryContext,
  type PanelQuery,
} from "@checkstack/dashboards-common";
import type { RegisteredDataSource } from "../hooks/registries";

/**
 * One query's result: its gate-fused read. A panel renders `denied` as "no
 * access", `error` as an error and only a READY read as data (or "no
 * data"), so a failed or refused query never shows as an empty chart.
 */
export interface QueryResultEntry {
  refId: string;
  read: GatedRead<DataFrame[]>;
  /** The query waits for the reader to choose something (see `PanelQueryRead`). */
  needsInput?: string;
  /** The plugin of the data source is gone (see `PanelQueryRead`). */
  notInstalled?: boolean;
}

/** A query that cannot run until the reader picks something: a prompt, not an error. */
function needsInputEntry({
  refId,
  message,
}: {
  refId: string;
  message: string;
}): QueryResultEntry {
  return {
    refId,
    read: staticRead({ state: "idle" }),
    needsInput: message,
  };
}

/** A query whose data source is not installed: trying again does not help. */
function notInstalledEntry({
  refId,
}: {
  refId: string;
}): QueryResultEntry {
  return {
    refId,
    notInstalled: true,
    read: staticRead({
      state: "error",
      error: new Error("The plugin that provides this data source is not installed"),
    }),
  };
}

/**
 * Keeps the last READY read while a refresh (a new time range, an auto-refresh
 * tick: a new query key) loads, so a panel does not flash a skeleton on every
 * refresh. Every other state (denied, error, idle) passes through at once.
 */
function useKeepLastReady(
  read: GatedRead<DataFrame[]>,
): GatedRead<DataFrame[]> {
  const last = useRef<GatedRead<DataFrame[]> | null>(null);
  if (read.state === "ready") {
    last.current = read;
    return read;
  }
  if (read.state === "loading" && last.current?.state === "ready") {
    return { ...last.current, isFetching: true, refetch: read.refetch };
  }
  if (read.state !== "loading") last.current = null;
  return read;
}

interface ChainProps {
  queries: PanelQuery[];
  index: number;
  results: QueryResultEntry[];
  dataSources: ReadonlyMap<string, RegisteredDataSource>;
  context: DataSourceQueryContext;
  enabled: boolean;
  render: (results: QueryResultEntry[]) => React.ReactNode;
}

/** Runs ONE query with its data source's hook, then renders the next link. */
const QueryLink: React.FC<ChainProps & { dataSource: RegisteredDataSource }> = ({
  dataSource,
  ...props
}) => {
  const query = props.queries[props.index];
  // A query may read from its own system (global dashboards).
  const context = useMemo(
    () =>
      query.systemId && query.systemId !== props.context.systemId
        ? { ...props.context, systemId: query.systemId }
        : props.context,
    [query.systemId, props.context],
  );
  const result = useKeepLastReady(
    dataSource.metadata.useQueryData({
      query: query.query,
      context,
      enabled: props.enabled,
    }),
  );
  const entry: QueryResultEntry = {
    refId: query.refId,
    read: mapRead(result, (frames) =>
      applyLegend({ frames, legend: query.legend }),
    ),
  };
  return (
    <QueryChain
      {...props}
      index={props.index + 1}
      results={[...props.results, entry]}
    />
  );
};

/**
 * Executes a panel's queries as a chain of components - one per query - and
 * hands the accumulated results to `render` at the end. Each link calls its
 * data source's `useQueryData` hook; keying a link by data source id remounts
 * it when the source changes, so every component's hook order stays fixed.
 * Results flow down as props: no effects, no state, no update loops.
 */
export const QueryChain: React.FC<ChainProps> = (props) => {
  const { queries, index, results, dataSources, render } = props;
  if (index >= queries.length) return <>{render(results)}</>;

  const query = queries[index];
  if (query.hidden) {
    return <QueryChain {...props} index={index + 1} />;
  }
  const dataSource = dataSources.get(query.dataSourceId);
  if (!query.systemId && !props.context.systemId) {
    // Global dashboard and the query names no system yet.
    return (
      <QueryChain
        {...props}
        index={index + 1}
        results={[
          ...results,
          needsInputEntry({
            refId: query.refId,
            message: "Pick a system to see data",
          }),
        ]}
      />
    );
  }
  if (!dataSource) {
    return (
      <QueryChain
        {...props}
        index={index + 1}
        results={[
          ...results,
          notInstalledEntry({ refId: query.refId }),
        ]}
      />
    );
  }
  return (
    <QueryLink
      key={`${query.refId}:${query.dataSourceId}:${query.systemId ?? ""}`}
      {...props}
      dataSource={dataSource}
    />
  );
};
