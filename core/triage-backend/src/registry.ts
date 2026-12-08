import type { PluginMetadata } from "@checkstack/common";
import type { TriageScope } from "@checkstack/triage-common";
import type {
  TriageIssueSource,
  TriageScopeProvider,
  TriageSystemDirectory,
  TriageTaskSource,
  TriageTimelineProvider,
  TriageWallViewProvider,
} from "./extension-points";
import type { LegacySystemSignalsContributor } from "./legacy";

type TriageScopeName = Exclude<TriageScope, "all">;

/**
 * Everything contributed to triage. Rebuilt identically on every pod from the
 * buffered extension-point registrations at boot (derived, not a source of
 * truth), so every pod aggregates the same sources.
 */
export interface TriageRegistry {
  readonly sources: readonly TriageIssueSource[];
  readonly legacy: readonly LegacySystemSignalsContributor[];
  readonly scopes: ReadonlyMap<TriageScopeName, TriageScopeProvider>;
  readonly directory: TriageSystemDirectory | undefined;
  readonly tasks: readonly TriageTaskSource[];
  readonly timelines: readonly TriageTimelineProvider[];
  addSource(source: TriageIssueSource, meta: PluginMetadata): void;
  addLegacy(contributor: LegacySystemSignalsContributor): void;
  addScope(provider: TriageScopeProvider, meta: PluginMetadata): void;
  setDirectory(directory: TriageSystemDirectory, meta: PluginMetadata): void;
  addTaskSource(source: TriageTaskSource, meta: PluginMetadata): void;
  addTimeline(provider: TriageTimelineProvider, meta: PluginMetadata): void;
  addWallView(provider: TriageWallViewProvider, meta: PluginMetadata): void;
  /** The provider serving a non-Home wall-link view, if one is installed. */
  wallView(view: string): TriageWallViewProvider | undefined;
}

export function createTriageRegistry(): TriageRegistry {
  const sources: TriageIssueSource[] = [];
  const legacy: LegacySystemSignalsContributor[] = [];
  const scopes = new Map<TriageScopeName, TriageScopeProvider>();
  const tasks: TriageTaskSource[] = [];
  const timelines: TriageTimelineProvider[] = [];
  const wallViews = new Map<string, TriageWallViewProvider>();
  let directory: TriageSystemDirectory | undefined;

  const assertUniqueSource = (sourceId: string, pluginId: string) => {
    if (
      sources.some((s) => s.sourceId === sourceId) ||
      legacy.some((c) => c.sourceId === sourceId)
    ) {
      throw new Error(
        `[triage] issue source "${sourceId}" (from ${pluginId}) is already registered`,
      );
    }
  };

  return {
    get sources() {
      return sources;
    },
    get legacy() {
      return legacy;
    },
    get scopes() {
      return scopes;
    },
    get directory() {
      return directory;
    },
    get tasks() {
      return tasks;
    },
    get timelines() {
      return timelines;
    },
    addSource(source, meta) {
      assertUniqueSource(source.sourceId, meta.pluginId);
      sources.push(source);
    },
    addLegacy(contributor) {
      // A plugin migrated to triage while still registering its legacy
      // contributor would be counted twice: the native source wins.
      if (sources.some((s) => s.sourceId === contributor.sourceId)) return;
      assertUniqueSource(contributor.sourceId, "legacy");
      legacy.push(contributor);
    },
    addScope(provider, meta) {
      if (scopes.has(provider.scope)) {
        throw new Error(
          `[triage] scope "${provider.scope}" (from ${meta.pluginId}) is already provided`,
        );
      }
      scopes.set(provider.scope, provider);
    },
    setDirectory(next, meta) {
      if (directory) {
        throw new Error(
          `[triage] a system directory is already provided (second one from ${meta.pluginId})`,
        );
      }
      directory = next;
    },
    addTaskSource(source, meta) {
      if (tasks.some((t) => t.sourceId === source.sourceId)) {
        throw new Error(
          `[triage] task source "${source.sourceId}" (from ${meta.pluginId}) is already registered`,
        );
      }
      tasks.push(source);
    },
    addTimeline(provider, meta) {
      if (timelines.some((t) => t.sourceId === provider.sourceId)) {
        throw new Error(
          `[triage] timeline "${provider.sourceId}" (from ${meta.pluginId}) is already registered`,
        );
      }
      timelines.push(provider);
    },
    addWallView(provider, meta) {
      if (wallViews.has(provider.view)) {
        throw new Error(
          `[triage] wall view "${provider.view}" (from ${meta.pluginId}) is already provided`,
        );
      }
      wallViews.set(provider.view, provider);
    },
    wallView: (view) => wallViews.get(view),
  };
}
