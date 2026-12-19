import { resolveText } from "@checkstack/common";
import { useMemo } from "react";
import type React from "react";
import {
  getLazyContribution,
  useSlotExtensions,
} from "@checkstack/frontend-api";
import {
  DashboardDataSourceSlot,
  DashboardVisualizationSlot,
  type DashboardDataSourceMetadata,
  type DashboardVisualizationMetadata,
  type DataSourceQueryEditorProps,
  type VisualizationProps,
} from "@checkstack/dashboards-common";

export interface RegisteredDataSource {
  metadata: DashboardDataSourceMetadata;
  Editor: React.ComponentType<DataSourceQueryEditorProps>;
}

export interface RegisteredVisualization {
  metadata: DashboardVisualizationMetadata;
  Component: React.ComponentType<VisualizationProps>;
}

type AnyComponent = React.ComponentType<Record<string, unknown>>;

/**
 * Resolve a slot extension's component: eager components as-is, lazy ones
 * wrapped in the framework's Suspense + error boundary (stable per id).
 */
function resolveComponent<P>({
  id,
  component,
  load,
}: {
  id: string;
  component?: React.ComponentType<P>;
  load?: () => Promise<{ default: React.ComponentType<P> }>;
}): React.ComponentType<P> | undefined {
  if (component) return component;
  if (!load) return undefined;
  // The lazy wrapper is typed with the framework's shared prop upper bound;
  // the slot's own context type is what callers actually pass.
  const lazy: AnyComponent = getLazyContribution({
    id,
    load: load as () => Promise<{ default: AnyComponent }>,
  });
  return lazy as React.ComponentType<P>;
}

/** All contributed data sources, keyed by qualified id, in label order. */
export function useDataSources(): ReadonlyMap<string, RegisteredDataSource> {
  const extensions = useSlotExtensions(DashboardDataSourceSlot);
  return useMemo(() => {
    const entries: Array<[string, RegisteredDataSource]> = [];
    for (const ext of extensions) {
      if (!ext.metadata) continue;
      const Editor = resolveComponent<DataSourceQueryEditorProps>({
        id: ext.id,
        component: ext.component,
        load: ext.load,
      });
      if (!Editor) continue;
      entries.push([ext.metadata.dataSourceId, { metadata: ext.metadata, Editor }]);
    }
    entries.sort((a, b) => resolveText(a[1].metadata.label).localeCompare(
        resolveText(b[1].metadata.label),
      ));
    return new Map(entries);
  }, [extensions]);
}

/** All visualizations (built-in + contributed), keyed by id, sorted. */
export function useVisualizations(): ReadonlyMap<string, RegisteredVisualization> {
  const extensions = useSlotExtensions(DashboardVisualizationSlot);
  return useMemo(() => {
    const entries: Array<[string, RegisteredVisualization]> = [];
    for (const ext of extensions) {
      if (!ext.metadata) continue;
      const Component = resolveComponent<VisualizationProps>({
        id: ext.id,
        component: ext.component,
        load: ext.load,
      });
      if (!Component) continue;
      entries.push([ext.metadata.visualizationId, { metadata: ext.metadata, Component }]);
    }
    entries.sort(
      (a, b) =>
        (a[1].metadata.order ?? 100) - (b[1].metadata.order ?? 100) ||
        resolveText(a[1].metadata.label).localeCompare(
        resolveText(b[1].metadata.label),
      ),
    );
    return new Map(entries);
  }, [extensions]);
}
