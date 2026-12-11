import { inArray } from "drizzle-orm";
import { ORPCError } from "@orpc/server";
import type { AuthService, AuthUser } from "@checkstack/backend-api";
import {
  buildProblemScopeClauses,
  canReadRef,
  clampRecoveryMs,
  scopeClausesAllow,
  type ListProblemsInput,
  type ProblemCounts,
  type ProblemDetail,
  type ProblemEvidence,
  type ProblemGateFacts,
  type ProblemKey,
  type ProblemKind,
  type ProblemKindInfo,
  type ProblemLinkType,
  type ProblemPage,
} from "@checkstack/problems-common";
import * as schema from "./schema";
import { resolveGateFacts } from "./facts";
import type {
  ProblemKindHandle,
  ProblemKindRegistration,
  ProblemLinkHandle,
  ProblemLinkTypeRegistration,
  ProblemMuteHandle,
} from "./extension-point";
import type { MuteRef } from "./lifecycle";
import type { ProblemsRegistry } from "./registry";
import {
  problemHref,
  rowToSummary,
  rowWindows,
  type ApplyResult,
  type ProblemStore,
} from "./store";

/** What the service needs once the plugin's `init` has run. */
export interface ProblemsRuntime {
  store: ProblemStore;
  auth: Pick<AuthService, "resolveReadScope">;
  /** Schedule the close timer of a problem (deterministic job id). */
  scheduleTimer(args: { problemId: string; closeAt: Date }): Promise<void>;
  /** Kick the outbox dispatcher for freshly written rows. */
  scheduleDispatch(args: { problemId: string; seq: number }): Promise<void>;
  logger: { warn(message: string): void; debug(message: string): void };
  now(): Date;
}

const MAX_EVENTS = 500;
const MAX_PREVIOUS = 10;

/**
 * The problems platform: extension-point handles (report, links, mutes) and
 * the read side of the router. Handles are created at `register` time (so a
 * contributor can keep them), and wait for the runtime from `init`.
 */
export function createProblemsService({ registry }: { registry: ProblemsRegistry }) {
  let resolveRuntime: ((runtime: ProblemsRuntime) => void) | undefined;
  const runtimeReady = new Promise<ProblemsRuntime>((resolve) => {
    resolveRuntime = resolve;
  });

  const labels = {
    labelOf: (kindId: string) => {
      const kind = registry.kind(kindId)?.kind;
      return kind ? { label: kind.label, icon: kind.icon } : undefined;
    },
  };

  /** After commit: timers and dispatch are queue jobs, so any pod picks them up. */
  const afterCommit = async ({ runtime, result }: { runtime: ProblemsRuntime; result: ApplyResult }) => {
    if (!result.problemId) return;
    try {
      if (result.closeAt && result.state !== "closed") {
        await runtime.scheduleTimer({ problemId: result.problemId, closeAt: result.closeAt });
      }
      const last = result.outboxSeqs.at(-1);
      if (last !== undefined) {
        await runtime.scheduleDispatch({ problemId: result.problemId, seq: last });
      }
    } catch (error) {
      // The sweep catches missed timers and undispatched rows.
      runtime.logger.warn(`[problems] scheduling after commit failed: ${String(error)}`);
    }
  };

  const mutedFor = async (args: {
    kindId: string;
    systemId: string | null;
    environmentId: string | null;
  }): Promise<MuteRef | null> => {
    for (const { muteKind, source } of registry.muteSources()) {
      const mute = await source.mutedFor(args);
      if (mute) return { kind: muteKind, id: mute.id };
    }
    return null;
  };

  const factsFor = async ({
    runtime,
    user,
    auth,
    withLinkTypes,
  }: {
    runtime: ProblemsRuntime;
    user: AuthUser | undefined;
    auth?: Pick<AuthService, "resolveReadScope">;
    withLinkTypes: boolean;
  }): Promise<ProblemGateFacts> => {
    const gates = [
      ...registry.kinds().map((k) => k.kind.gate),
      ...(withLinkTypes ? registry.linkTypes().map((l) => l.linkType.gate) : []),
    ];
    return resolveGateFacts({ auth: auth ?? runtime.auth, user, gates });
  };

  const clausesFor = (facts: ProblemGateFacts) =>
    buildProblemScopeClauses({
      kinds: registry.kinds().map((k) => ({ kindId: k.kind.kindId, gate: k.kind.gate })),
      facts,
    });

  /** The given problems, and those of them `actor` may read (kind gates applied). */
  const readableRows = async ({ problemIds, actor }: { problemIds: string[]; actor: AuthUser }) => {
    const runtime = await runtimeReady;
    const facts = await factsFor({ runtime, user: actor, withLinkTypes: false });
    const clauses = clausesFor(facts);
    const rows = await runtime.store.getRows({ problemIds });
    return {
      rows,
      readable: rows.filter((row) =>
        scopeClausesAllow({ clauses, row: { kindId: row.kindId, gateId: row.gateId } }),
      ),
    };
  };

  return {
    attachRuntime(runtime: ProblemsRuntime) {
      resolveRuntime?.(runtime);
    },
    runtime: () => runtimeReady,
    mutedFor,

    kindHandle<TKey extends ProblemKey, TEvidence extends ProblemEvidence>(
      kind: ProblemKind<TKey, TEvidence>,
      _registration: ProblemKindRegistration<TKey, TEvidence>,
    ): ProblemKindHandle<TKey, TEvidence> {
      return {
        report: async (input) => {
          const runtime = await runtimeReady;
          const key = kind.key.parse(input.key);
          const evidence = kind.evidence.parse(input.evidence);
          const identity = {
            kindId: kind.kindId,
            dedupeKey: kind.dedupeKey(key),
            key,
            gateId: kind.gateId(key),
            systemId: kind.systemId(key),
            environmentId: kind.environmentId(key),
          };
          const mutedNow =
            input.condition === "bad"
              ? await mutedFor({
                  kindId: kind.kindId,
                  systemId: identity.systemId,
                  environmentId: identity.environmentId,
                })
              : null;
          const result = await runtime.store.applyReport({
            identity,
            report: {
              condition: input.condition,
              severity: input.severity,
              title: input.title,
              summary: input.summary ?? null,
              evidence,
              observedAt: input.observedAt,
              recoveryMs: clampRecoveryMs({
                recoveryMs: input.recoveryMs ?? kind.recovery.defaultMs,
              }),
              flapLookbackMs: input.flapLookbackMs ?? kind.flap.lookbackMs,
            },
            kind: { clear: kind.recovery.clear, notifyOnDeescalate: kind.notifyOnDeescalate },
            ...(input.sourceEventId === undefined ? {} : { sourceEventId: input.sourceEventId }),
            mutedNow,
          });
          await afterCommit({ runtime, result });
          return {
            problemId: result.problemId,
            href: result.problemId ? problemHref({ problemId: result.problemId }) : null,
            state: result.state,
          };
        },
        deleteForSubject: async (match) => {
          const runtime = await runtimeReady;
          return runtime.store.deleteForSubject({ kindId: kind.kindId, match });
        },
        findActive: async (rawKey) => {
          const runtime = await runtimeReady;
          const key = kind.key.parse(rawKey);
          const row = await runtime.store.findActive({
            kindId: kind.kindId,
            dedupeKey: kind.dedupeKey(key),
          });
          return row ? rowToSummary({ row, labels }) : null;
        },
      };
    },

    linkHandle(
      linkType: ProblemLinkType,
      _registration: ProblemLinkTypeRegistration,
    ): ProblemLinkHandle {
      return {
        link: async ({ problemId, objectId, label }) => {
          const runtime = await runtimeReady;
          await runtime.store.link({
            problemId,
            linkTypeId: linkType.linkTypeId,
            objectId,
            label: label ?? null,
            now: runtime.now(),
          });
        },
        unlink: async ({ problemId, objectId }) => {
          const runtime = await runtimeReady;
          await runtime.store.unlink({ problemId, linkTypeId: linkType.linkTypeId, objectId });
        },
        assertReadable: async ({ problemIds, actor }) => {
          const unique = [...new Set(problemIds)];
          const { readable } = await readableRows({ problemIds: unique, actor });
          const ok = new Set(readable.map((row) => row.id));
          const denied = unique.filter((id) => !ok.has(id));
          if (denied.length > 0) {
            throw new ORPCError("FORBIDDEN", {
              message: `Cannot read problem(s): ${denied.join(", ")}`,
            });
          }
        },
        listLinked: async ({ objectId, actor }) => {
          const runtime = await runtimeReady;
          const ids = await runtime.store.linkedProblemIds({
            linkTypeId: linkType.linkTypeId,
            objectId,
          });
          const { readable } = await readableRows({ problemIds: ids, actor });
          return readable
            .toSorted((a, b) => b.openedAt.getTime() - a.openedAt.getTime())
            .map((row) => rowToSummary({ row, labels }));
        },
        deleteForObject: async ({ objectId }) => {
          const runtime = await runtimeReady;
          await runtime.store.deleteLinksForObject({ linkTypeId: linkType.linkTypeId, objectId });
        },
      };
    },

    muteHandle({ muteKind }: { muteKind: string }): ProblemMuteHandle {
      return {
        ended: async ({ muteId }) => {
          const runtime = await runtimeReady;
          const expected = { kind: muteKind, id: muteId };
          const rows = await runtime.store.mutedActive({ muteKind, muteId });
          for (const row of rows) {
            const stillMuted = await mutedFor({
              kindId: row.kindId,
              systemId: row.systemId,
              environmentId: row.environmentId,
            });
            // The ending mute may still answer for a moment; ignore it.
            const other = stillMuted && !(stillMuted.kind === muteKind && stillMuted.id === muteId)
              ? stillMuted
              : null;
            const result = await runtime.store.applyUnmute({
              problemId: row.id,
              now: runtime.now(),
              stillMuted: other,
              expected,
            });
            await afterCommit({ runtime, result });
          }
        },
      };
    },

    // ─── Read side (router) ──────────────────────────────────────────────

    async listProblems({
      user,
      auth,
      input,
    }: {
      user: AuthUser | undefined;
      auth: Pick<AuthService, "resolveReadScope">;
      input: ListProblemsInput;
    }): Promise<ProblemPage> {
      const runtime = await runtimeReady;
      const facts = await factsFor({ runtime, user, auth, withLinkTypes: false });
      const { rows, total } = await runtime.store.list({
        clauses: clausesFor(facts),
        filter: {
          ...(input.states ? { states: input.states } : {}),
          ...(input.kindIds ? { kindIds: input.kindIds } : {}),
          ...(input.systemIds ? { systemIds: input.systemIds } : {}),
          ...(input.environmentId === undefined ? {} : { environmentId: input.environmentId }),
          ...(input.includeUnscoped === undefined ? {} : { includeUnscoped: input.includeUnscoped }),
          ...(input.since ? { since: input.since } : {}),
        },
        limit: input.limit,
        offset: input.offset,
      });
      return { problems: rows.map((row) => rowToSummary({ row, labels })), total };
    },

    async getProblemCounts({
      user,
      auth,
      systemIds,
      environmentId,
    }: {
      user: AuthUser | undefined;
      auth: Pick<AuthService, "resolveReadScope">;
      systemIds?: string[];
      environmentId?: string | null;
    }): Promise<ProblemCounts> {
      const runtime = await runtimeReady;
      const facts = await factsFor({ runtime, user, auth, withLinkTypes: false });
      const counts = await runtime.store.counts({
        clauses: clausesFor(facts),
        filter: {
          ...(systemIds ? { systemIds } : {}),
          ...(environmentId === undefined ? {} : { environmentId }),
        },
      });
      return { ...counts, total: counts.open + counts.recovering + counts.flapping };
    },

    async getProblem({
      user,
      auth,
      id,
    }: {
      user: AuthUser | undefined;
      auth: Pick<AuthService, "resolveReadScope">;
      id: string;
    }): Promise<ProblemDetail> {
      const runtime = await runtimeReady;
      const facts = await factsFor({ runtime, user, auth, withLinkTypes: true });
      const row = await runtime.store.getRow({ problemId: id });
      if (
        !row ||
        !scopeClausesAllow({
          clauses: clausesFor(facts),
          row: { kindId: row.kindId, gateId: row.gateId },
        })
      ) {
        // Not found and not readable look the same: no existence leak.
        throw new ORPCError("NOT_FOUND", { message: "Problem not found" });
      }
      const [events, previous, links] = await Promise.all([
        runtime.store.events({ problemId: id, limit: MAX_EVENTS }),
        runtime.store.previousOccurrences({ row, limit: MAX_PREVIOUS }),
        runtime.store.links({ problemId: id }),
      ]);
      const windows = rowWindows(row);
      return {
        ...rowToSummary({ row, labels }),
        key: row.key,
        evidenceAtOpen: row.evidenceAtOpen,
        evidenceAtClose: row.evidenceAtClose,
        evidenceLatest: row.evidenceLatest,
        recoveryMs: windows.recoveryMs,
        flapLookbackMs: windows.flapLookbackMs,
        stableMs: windows.stableMs,
        mutedBy:
          row.mutedByKind && row.mutedById ? { kind: row.mutedByKind, id: row.mutedById } : null,
        events: events.rows.map((event) => ({
          seq: event.seq,
          at: event.at,
          type: event.type,
          severity: event.severity,
          note: event.note,
        })),
        eventsTruncated: events.truncated,
        previousOccurrences: previous.map((p) => rowToSummary({ row: p, labels })),
        links: links.flatMap((link) => {
          const type = registry.linkType(link.linkTypeId)?.linkType;
          if (!type || !canReadRef({ gate: type.gate, gateId: link.objectId, facts })) return [];
          return [
            {
              linkTypeId: link.linkTypeId,
              linkTypeLabel: type.label,
              objectId: link.objectId,
              label: link.label,
              href: type.href(link.objectId),
              createdAt: link.createdAt,
            },
          ];
        }),
      };
    },

    listProblemKinds(): ProblemKindInfo[] {
      return registry
        .kinds()
        .map(({ kind }) => ({
          kindId: kind.kindId,
          ownerPluginId: kind.ownerPluginId,
          label: kind.label,
          description: kind.description,
          icon: kind.icon,
          recoveryDefaultMs: kind.recovery.defaultMs,
          clear: kind.recovery.clear,
        }))
        .toSorted((a, b) => a.label.localeCompare(b.label));
    },

    async listLinkedProblems({
      user,
      auth,
      linkTypeId,
      objectId,
    }: {
      user: AuthUser | undefined;
      auth: Pick<AuthService, "resolveReadScope">;
      linkTypeId: string;
      objectId: string;
    }): Promise<ProblemPage> {
      const runtime = await runtimeReady;
      const type = registry.linkType(linkTypeId)?.linkType;
      if (!type) return { problems: [], total: 0 };
      const facts = await factsFor({ runtime, user, auth, withLinkTypes: true });
      if (!canReadRef({ gate: type.gate, gateId: objectId, facts })) {
        return { problems: [], total: 0 };
      }
      const ids = await runtime.store.linkedProblemIds({ linkTypeId, objectId });
      if (ids.length === 0) return { problems: [], total: 0 };
      const { rows, total } = await runtime.store.list({
        clauses: clausesFor(facts),
        filter: { states: ["open", "recovering", "flapping", "closed"] },
        limit: 200,
        offset: 0,
        extra: inArray(schema.problems.id, ids),
      });
      return { problems: rows.map((row) => rowToSummary({ row, labels })), total };
    },
  };
}

export type ProblemsService = ReturnType<typeof createProblemsService>;
