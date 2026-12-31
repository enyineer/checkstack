import { createOwnedRegistry } from "@checkstack/backend-api";
import {
  eraseProblemKind,
  type ProblemGate,
  type ErasedProblemKind,
  type ProblemEvidence,
  type ProblemKey,
  type ProblemKind,
  type ProblemLinkType,
  type ProblemMessage,
} from "@checkstack/problems-common";
import type {
  ProblemGateReader,
  ProblemKindRegistration,
  ProblemLinkTypeRegistration,
  ProblemMuteSource,
  ProblemSnapshot,
} from "@checkstack/problems-backend-api";

/**
 * A stored problem with key and evidence still untyped (as read from the DB),
 * plus the schema versions they were stored at.
 */
export type RawProblemSnapshot = ProblemSnapshot<ProblemKey, ProblemEvidence> & {
  keyVersion: number;
  evidenceVersion: number;
};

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
 *
 * Three owner-tracking registries back it, one per extension point. Kind and link-type ids are built
 * qualified in the owner's `*-common` (`defineProblemKind`), so they use
 * "verify": a plugin cannot register into another plugin's namespace. Mute
 * kinds are `<pluginId>.<source.id>` ("prefix"). A duplicate throws naming both
 * plugins and an uninstalled plugin's entries leave with it.
 */
export function createProblemsRegistry() {
  const kinds = createOwnedRegistry<RegisteredKind>({
    name: "problems.kind",
    idMode: "verify",
    idOf: ({ kind }) => kind.id,
  });
  const linkTypes = createOwnedRegistry<RegisteredLinkType>({
    name: "problems.linkType",
    idMode: "verify",
    idOf: ({ linkType }) => linkType.id,
  });
  const muteSources = createOwnedRegistry<RegisteredMuteSource & { id: string }>({
    name: "problems.muteSource",
    idMode: "prefix",
  });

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
      const notify = registration.notify;
      kinds.register({ owner: { pluginId }, definition: {
        kind: eraseProblemKind(kind),
        ...(notify
          ? {
              notify: async (args) => {
                // Stored data is migrated from the version it was written at.
                const { keyVersion, evidenceVersion } = args.problem;
                const readEvidence = (data: unknown) =>
                  kind.evidence.parse({ version: evidenceVersion, data });
                const key = await kind.key.parse({
                  version: keyVersion,
                  data: args.problem.key,
                });
                const evidenceAtOpen = await readEvidence(args.problem.evidenceAtOpen);
                const evidenceLatest = await readEvidence(args.problem.evidenceLatest);
                const evidenceAtClose =
                  args.problem.evidenceAtClose === null
                    ? null
                    : await readEvidence(args.problem.evidenceAtClose);
                const {
                  keyVersion: _keyVersion,
                  evidenceVersion: _evidenceVersion,
                  ...snapshot
                } = args.problem;
                await notify({
                  ...args,
                  problem: { ...snapshot, key, evidenceAtOpen, evidenceLatest, evidenceAtClose },
                });
              },
            }
          : {}),
      } });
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
      linkTypes.register({
        owner: { pluginId },
        definition: { linkType, registration },
      });
    },
    addMuteSource({ source, pluginId }: { source: ProblemMuteSource; pluginId: string }): string {
      if (source.linkType && source.linkType.ownerPluginId !== pluginId) {
        throw new Error(
          `Plugin ${pluginId} cannot link muted problems with link type ${source.linkType.id} (owned by ${source.linkType.ownerPluginId})`,
        );
      }
      return muteSources.register({
        owner: { pluginId },
        definition: { id: source.id, muteKind: `${pluginId}.${source.id}`, source },
      }).id;
    },
    kind(kindId: string): RegisteredKind | undefined {
      return kinds.get(kindId);
    },
    /** See `ProblemGateReader`. */
    gateOf({ kindId, key }: Parameters<ProblemGateReader["gateOf"]>[0]): ReturnType<ProblemGateReader["gateOf"]> {
      const kind = kinds.get(kindId)?.kind;
      if (!kind) return;
      try {
        return { gate: kind.gate, gateId: kind.describeKey(key).gateId };
      } catch {
        // Not a key of this kind (any more): there is no object to check.
        return;
      }
    },
    kinds(): RegisteredKind[] {
      return kinds.list();
    },
    linkType(linkTypeId: string): RegisteredLinkType | undefined {
      return linkTypes.get(linkTypeId);
    },
    linkTypes(): RegisteredLinkType[] {
      return linkTypes.list();
    },
    muteSources(): readonly RegisteredMuteSource[] {
      return muteSources.list();
    },
    /** Who may read one mute object of this kind; undefined: nobody is told its name. */
    muteGate(muteKind: string): ProblemGate | undefined {
      const source = muteSources.get(muteKind)?.source;
      return source?.gate ?? source?.linkType?.gate;
    },
    muteGates(): Array<{ id: string; gate: ProblemGate }> {
      return muteSources
        .list()
        .flatMap(({ muteKind, source }) => (source.gate ? [{ id: muteKind, gate: source.gate }] : []));
    },
  };
}

export type ProblemsRegistry = ReturnType<typeof createProblemsRegistry>;
