import {
  eraseProblemKind,
  type ErasedProblemKind,
  type ProblemEvidence,
  type ProblemKey,
  type ProblemKind,
  type ProblemLinkType,
  type ProblemMessage,
} from "@checkstack/problems-common";
import type {
  ProblemKindRegistration,
  ProblemLinkTypeRegistration,
  ProblemMuteSource,
  ProblemSnapshot,
} from "./extension-point";

/** A stored problem with key and evidence still untyped (as read from the DB). */
export type RawProblemSnapshot = ProblemSnapshot<ProblemKey, ProblemEvidence>;

export interface ErasedNotifyArgs {
  message: ProblemMessage;
  problem: RawProblemSnapshot;
  idempotencyKey: string;
  flapSummary: string | null;
  defaultFollowerUserIds: string[];
}

export interface RegisteredKind {
  kind: ErasedProblemKind;
  /** Parses key and evidence with the kind's schemas, then calls the typed callback. */
  notify?: (args: ErasedNotifyArgs) => Promise<void>;
}

export interface RegisteredLinkType {
  linkType: ProblemLinkType;
  registration: ProblemLinkTypeRegistration;
}

export interface RegisteredMuteSource {
  muteKind: string;
  source: ProblemMuteSource;
}

/**
 * Everything contributed on `problemsExtensionPoint`. Pod-local by design:
 * it is CODE (definitions and callbacks), registered identically on every pod
 * at boot; no lifecycle state lives here.
 */
export function createProblemsRegistry() {
  const kinds = new Map<string, RegisteredKind>();
  const linkTypes = new Map<string, RegisteredLinkType>();
  const muteSources: RegisteredMuteSource[] = [];

  return {
    addKind<TKey extends ProblemKey, TEvidence extends ProblemEvidence>({
      kind,
      registration,
      pluginId,
    }: {
      kind: ProblemKind<TKey, TEvidence>;
      registration: ProblemKindRegistration<TKey, TEvidence>;
      pluginId: string;
    }): void {
      if (kind.ownerPluginId !== pluginId) {
        throw new Error(
          `Plugin ${pluginId} cannot register problem kind ${kind.kindId} (owned by ${kind.ownerPluginId})`,
        );
      }
      if (kinds.has(kind.kindId)) {
        throw new Error(`Problem kind ${kind.kindId} is registered twice`);
      }
      const notify = registration.notify;
      kinds.set(kind.kindId, {
        kind: eraseProblemKind(kind),
        ...(notify
          ? {
              notify: async (args) => {
                const key = kind.key.parse(args.problem.key);
                const evidenceAtOpen = kind.evidence.parse(args.problem.evidenceAtOpen);
                const evidenceLatest = kind.evidence.parse(args.problem.evidenceLatest);
                const evidenceAtClose =
                  args.problem.evidenceAtClose === null
                    ? null
                    : kind.evidence.parse(args.problem.evidenceAtClose);
                await notify({
                  ...args,
                  problem: { ...args.problem, key, evidenceAtOpen, evidenceLatest, evidenceAtClose },
                });
              },
            }
          : {}),
      });
    },
    addLinkType({
      linkType,
      registration,
      pluginId,
    }: {
      linkType: ProblemLinkType;
      registration: ProblemLinkTypeRegistration;
      pluginId: string;
    }): void {
      if (linkType.ownerPluginId !== pluginId) {
        throw new Error(
          `Plugin ${pluginId} cannot register problem link type ${linkType.linkTypeId} (owned by ${linkType.ownerPluginId})`,
        );
      }
      if (linkTypes.has(linkType.linkTypeId)) {
        throw new Error(`Problem link type ${linkType.linkTypeId} is registered twice`);
      }
      linkTypes.set(linkType.linkTypeId, { linkType, registration });
    },
    addMuteSource({ source, pluginId }: { source: ProblemMuteSource; pluginId: string }): string {
      if (source.linkType && source.linkType.ownerPluginId !== pluginId) {
        throw new Error(
          `Plugin ${pluginId} cannot link muted problems with link type ${source.linkType.linkTypeId} (owned by ${source.linkType.ownerPluginId})`,
        );
      }
      const muteKind = `${pluginId}.${source.id}`;
      if (muteSources.some((existing) => existing.muteKind === muteKind)) {
        throw new Error(`Problem mute source ${muteKind} is registered twice`);
      }
      muteSources.push({ muteKind, source });
      return muteKind;
    },
    kind(kindId: string): RegisteredKind | undefined {
      return kinds.get(kindId);
    },
    kinds(): RegisteredKind[] {
      return [...kinds.values()];
    },
    linkType(linkTypeId: string): RegisteredLinkType | undefined {
      return linkTypes.get(linkTypeId);
    },
    linkTypes(): RegisteredLinkType[] {
      return [...linkTypes.values()];
    },
    muteSources(): readonly RegisteredMuteSource[] {
      return muteSources;
    },
  };
}

export type ProblemsRegistry = ReturnType<typeof createProblemsRegistry>;
