import React, { useMemo } from "react";
import {
  applyLegend,
  type DataFrame,
  type DataSourceQueryContext,
  type PanelQuery,
} from "@checkstack/dashboards-common";
import type { RegisteredDataSource } from "../hooks/registries";

export interface QueryResultEntry {
  refId: string;
  frames: DataFrame[];
  isLoading: boolean;
  error: string | null;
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
  const result = dataSource.metadata.useQueryData({
    query: query.query,
    context,
    enabled: props.enabled,
  });
  const entry: QueryResultEntry = {
    refId: query.refId,
    frames: applyLegend({ frames: result.frames, legend: query.legend }),
    isLoading: result.isLoading,
    error: result.error ?? null,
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
          {
            refId: query.refId,
            frames: [],
            isLoading: false,
            error: "Pick a system for this query",
          },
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
          {
            refId: query.refId,
            frames: [],
            isLoading: false,
            error: `Data source "${query.dataSourceId}" is not installed`,
          },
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
