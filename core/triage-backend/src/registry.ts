import { assertQualifiedBy, type PluginMetadata } from "@checkstack/common";
import { createOwnedList, createOwnedRegistry } from "@checkstack/backend-api";
import {
  danglingKindReferences,
  type TriageIssueKindDefinition,
} from "@checkstack/triage-common";
import type {
  TriageCoverageGap,
  TriageIssueSource,
  TriageResponderProvider,
  TriageScopeProvider,
  TriageSystemDirectory,
  TriageTaskKindDefinition,
  TriageTaskSource,
  TriageTimelineProvider,
  TriageUnsubscribe,
  TriageWallViewProvider,
} from "@checkstack/triage-backend-api";

/** Default position of a responder provider that sets no `priority`. */
const DEFAULT_PRIORITY = 100;

/**
 * Everything contributed to triage. Rebuilt identically on every pod from the
 * buffered extension-point registrations at boot (derived, not a source of
 * truth), so every pod aggregates the same sources.
 *
 * Each contribution kind sits in an owner-tracking registry (`triage.*`) in
 * `"verify"` mode: ids are QUALIFIED by the contributing plugin and the prefix
 * is checked, a duplicate id throws naming both plugins, and an uninstalled
 * plugin's contributions leave with it (a source's change subscription is
 * unsubscribed at the same moment).
 */
export interface TriageRegistry {
  readonly sources: readonly TriageIssueSource[];
  /** Every contributed scope, by qualified id. */
  readonly scopes: ReadonlyMap<string, TriageScopeProvider>;
  readonly directory: TriageSystemDirectory | undefined;
  readonly tasks: readonly TriageTaskSource[];
  readonly timelines: readonly TriageTimelineProvider[];
  readonly coverageGaps: readonly TriageCoverageGap[];
  /** Responder providers, `priority` first. */
  readonly responders: readonly TriageResponderProvider[];
  /** Every issue kind declared by an installed source. */
  readonly kinds: readonly TriageIssueKindDefinition[];
  addSource(args: {
    source: TriageIssueSource;
    owner: PluginMetadata;
    /** Called when the source is removed (uninstall), with its change unsubscribe. */
    unsubscribe?: TriageUnsubscribe;
  }): void;
  addScope(args: {
    provider: TriageScopeProvider;
    owner: PluginMetadata;
  }): void;
  setDirectory(args: {
    directory: TriageSystemDirectory;
    owner: PluginMetadata;
  }): void;
  addTaskSource(args: {
    source: TriageTaskSource;
    owner: PluginMetadata;
  }): void;
  addTimeline(args: {
    provider: TriageTimelineProvider;
    owner: PluginMetadata;
  }): void;
  addWallView(args: {
    provider: TriageWallViewProvider;
    owner: PluginMetadata;
  }): void;
  addCoverageGap(args: { gap: TriageCoverageGap; owner: PluginMetadata }): void;
  addResponderProvider(args: {
    provider: TriageResponderProvider;
    owner: PluginMetadata;
  }): void;
  /** The provider serving a non-Home wall-link view, if one is installed. */
  wallView(view: string): TriageWallViewProvider | undefined;
  /** The task kind a source declared, by id. */
  taskKind(args: {
    sourceId: string;
    kind: string;
  }): TriageTaskKindDefinition | undefined;
  /** A scope id as stored or typed (a retired alias included) -> its current id. */
  resolveScopeId(scope: string): string;
  /** Kind references (`demotes` / `absorbs`) no installed source declares. */
  danglingKinds(): Array<{ kind: string; references: string }>;
}

function assertKindsQualified({
  sourceId,
  kinds,
  owner,
}: {
  sourceId: string;
  kinds: readonly { id: string }[];
  owner: Pick<PluginMetadata, "pluginId">;
}): void {
  if (kinds.length === 0) {
    throw new Error(`triage source "${sourceId}" declares no kind`);
  }
  for (const kind of kinds) {
    assertQualifiedBy({
      id: kind.id,
      pluginId: owner.pluginId,
      kind: "triage issue/task kind",
    });
  }
}

export function createTriageRegistry(): TriageRegistry {
  // A source's change subscription is dropped with the source (uninstall).
  const unsubscribers = new Map<string, TriageUnsubscribe>();
  const stopSubscription = (id: string): void => {
    const stop = unsubscribers.get(id);
    unsubscribers.delete(id);
    stop?.();
  };

  const sources = createOwnedRegistry<TriageIssueSource>({
    name: "triage.issueSource",
    idMode: "verify",
    idOf: (source) => source.sourceId,
    validate: ({ definition, owner }) =>
      assertKindsQualified({
        sourceId: definition.sourceId,
        kinds: definition.kinds,
        owner,
      }),
    onRemoved: ({ id }) => stopSubscription(id),
  });
  // Issue kinds, owned by the plugin that declared them (a duplicate throws).
  const kinds = createOwnedRegistry<TriageIssueKindDefinition>({
    name: "triage.issueKind",
    idMode: "verify",
  });
  const scopes = createOwnedRegistry<TriageScopeProvider>({
    name: "triage.scope",
    idMode: "verify",
    idOf: (provider) => provider.scope,
  });
  const tasks = createOwnedRegistry<TriageTaskSource>({
    name: "triage.taskSource",
    idMode: "verify",
    idOf: (source) => source.sourceId,
    validate: ({ definition, owner }) =>
      assertKindsQualified({
        sourceId: definition.sourceId,
        kinds: definition.kinds,
        owner,
      }),
  });
  const timelines = createOwnedRegistry<TriageTimelineProvider>({
    name: "triage.timeline",
    idMode: "verify",
    idOf: (provider) => provider.sourceId,
  });
  const wallViews = createOwnedRegistry<TriageWallViewProvider>({
    name: "triage.wallView",
    idMode: "verify",
    idOf: (provider) => provider.view,
  });
  const coverageGaps = createOwnedRegistry<TriageCoverageGap>({
    name: "triage.coverageGap",
    idMode: "verify",
  });
  // One system directory for the whole instance (the extension point is
  // single-owner; this registry is the second line of defence).
  const directories = createOwnedRegistry<{
    id: string;
    directory: TriageSystemDirectory;
  }>({ name: "triage.directory", idMode: "global", notNamespaced: "one slot" });
  // Responder providers have no id of their own.
  const responders = createOwnedList<TriageResponderProvider>({
    name: "triage.responder",
  });

  const scopeAliases = (): Map<string, string> => {
    const out = new Map<string, string>();
    for (const provider of scopes.list()) {
      for (const alias of provider.aliases ?? [])
        out.set(alias, provider.scope);
    }
    return out;
  };

  return {
    get sources() {
      return sources.list();
    },
    get scopes(): ReadonlyMap<string, TriageScopeProvider> {
      return new Map(
        scopes.list().map((provider) => [provider.scope, provider] as const),
      );
    },
    get directory() {
      return directories.list()[0]?.directory;
    },
    get tasks() {
      return tasks.list();
    },
    get timelines() {
      return timelines.list();
    },
    get coverageGaps() {
      return coverageGaps.list();
    },
    get responders() {
      return responders
        .list()
        .toSorted(
          (a, b) =>
            (a.priority ?? DEFAULT_PRIORITY) - (b.priority ?? DEFAULT_PRIORITY),
        );
    },
    get kinds() {
      return kinds.list();
    },
    addResponderProvider({ provider, owner }) {
      responders.add({ owner, item: provider });
    },
    addSource({ source, owner, unsubscribe }) {
      sources.register({ owner, definition: source });
      for (const kind of source.kinds) {
        kinds.register({ owner, definition: kind });
      }
      if (unsubscribe) unsubscribers.set(source.sourceId, unsubscribe);
    },
    addScope({ provider, owner }) {
      scopes.register({ owner, definition: provider });
    },
    setDirectory({ directory, owner }) {
      directories.register({
        owner,
        definition: { id: "directory", directory },
      });
    },
    addTaskSource({ source, owner }) {
      tasks.register({ owner, definition: source });
    },
    addTimeline({ provider, owner }) {
      timelines.register({ owner, definition: provider });
    },
    addWallView({ provider, owner }) {
      wallViews.register({ owner, definition: provider });
    },
    addCoverageGap({ gap, owner }) {
      coverageGaps.register({ owner, definition: gap });
    },
    wallView: (view) => wallViews.get(view),
    taskKind: ({ sourceId, kind }) =>
      tasks.get(sourceId)?.kinds.find((candidate) => candidate.id === kind),
    resolveScopeId: (scope) => scopeAliases().get(scope) ?? scope,
    danglingKinds: () => danglingKindReferences({ kinds: kinds.list() }),
  };
}
