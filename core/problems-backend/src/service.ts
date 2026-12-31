import { inArray } from "drizzle-orm";
import { ORPCError } from "@orpc/server";
import type { AuthService, AuthUser } from "@checkstack/backend-api";
import {
  buildProblemScopeClauses,
  canAssignResponder,
  canReadRef,
  clampRecoveryMs,
  scopeClausesAllow,
  type ListProblemsInput,
  type ListRecurringProblemsInput,
  type ListRecurringProblemsOutput,
  type ProblemCounts,
  type ProblemDetail,
  type ProblemEvidence,
  type ProblemGateFacts,
  type ProblemKey,
  type ProblemKind,
  type ProblemKindInfo,
  type ProblemLinkType,
  type ProblemPage,
  type ProblemStory,
  type ProblemStoryInput,
  type ProblemSummary,
  type SetProblemResponderOutput,
  normalizeStory,
  plainProblemSummary,
  summarizeSystemResponders,
} from "@checkstack/problems-common";
import { extractErrorMessage, resolveText } from "@checkstack/common";
import * as schema from "./schema";
import { storedCorrection } from "./wording";
import { resolveGateFacts } from "./facts";
import type {
  ProblemKindHandle,
  ProblemKindRegistration,
  ProblemLinkHandle,
  ProblemLinkTypeRegistration,
  ProblemMuteHandle,
} from "@checkstack/problems-backend-api";
import { mutedNote, muteLabel, SILENCED_SUFFIX, type MuteRef } from "./lifecycle";
import type { ProblemsRegistry } from "./registry";
import {
  problemHref,
  effectiveStory,
  effectiveStoryOrNull,
  rowToSummary,
  rowWindows,
  type AnnounceRemoved,
  type ApplyResult,
  type MuteLink,
  type ProblemRow,
  type ProblemStore,
} from "./store";

/** A mute that covers a problem now, with the link its source asks for. */
interface ResolvedMute {
  mute: MuteRef;
  link: MuteLink | null;
}

/** What the service needs once the plugin's `init` has run. */
export interface ProblemsRuntime {
  store: ProblemStore;
  auth: Pick<AuthService, "resolveReadScope">;
  /** Schedule the close timer of a problem (deterministic job id). */
  scheduleTimer(args: { problemId: string; closeAt: Date }): Promise<void>;
  /** Kick the outbox dispatcher for freshly written rows. */
  scheduleDispatch(args: { problemId: string; seq: number }): Promise<void>;
  /** Tell the subscribers of `resolved` that these problems are over (they are being deleted). */
  announceRemoved: AnnounceRemoved;
  logger: { warn(message: string): void; debug(message: string): void };
  now(): Date;
  /** Display names of users (an unknown user maps to null). */
  userNames(args: { ids: string[] }): Promise<Map<string, string | null>>;
}

/**
 * The note of a timeline entry as one reader may see it: what it refers to (an
 * incident, a maintenance window) is named only to those who may read that
 * object. Entries of an older release carry the name in the text itself.
 */
export function eventNoteFor({
  event,
  readableLabels,
  canReadLink,
  canReadMute,
}: {
  event: Pick<typeof schema.problemEvents.$inferSelect, "type" | "note" | "ref">;
  /** The names of the linked objects the caller may read. */
  readableLabels: ReadonlySet<string>;
  canReadLink(args: { linkTypeId: string; objectId: string }): boolean;
  canReadMute(args: { muteKind: string; muteId: string }): boolean;
}): string | null {
  const { type, note, ref } = event;
  if (ref?.type === "link") return canReadLink(ref) ? ref.label : null;
  if (ref?.type === "mute") {
    return note === null
      ? null
      : mutedNote({ note, label: canReadMute(ref) ? ref.label : null });
  }
  if (type === "linked") {
    const label = note?.replace(/^(?:Linked: )+/, "");
    return label !== undefined && readableLabels.has(label) ? note : null;
  }
  if (type === "muted" && note !== null) {
    // The name is free text: whatever follows is dropped, except the one ending
    // these entries had.
    const [before, name] = note.split(/ by (.*)/s, 2);
    if (name === undefined || !before?.endsWith("silenced")) return note;
    return name.endsWith(SILENCED_SUFFIX) ? before + SILENCED_SUFFIX : before;
  }
  return note;
}

const MAX_EVENTS = 500;
const MAX_RECURRING = 10;
const DAY_MS = 24 * 60 * 60 * 1000;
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
      return kind ? { label: resolveText(kind.label), icon: kind.icon } : undefined;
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

  const resolveMute = async (args: {
    kindId: string;
    systemId: string | null;
    environmentId: string | null;
  }): Promise<ResolvedMute | null> => {
    for (const { muteKind, source } of registry.muteSources()) {
      const found = await source.mutedFor(args);
      if (!found) continue;
      const label = muteLabel({
        noun: source.noun === undefined ? undefined : resolveText(source.noun),
        label: found.label,
      });
      const mute = { kind: muteKind, id: found.id, ...(label ? { label } : {}) };
      return {
        mute,
        link: source.linkType
          ? { mute, linkTypeId: source.linkType.id, label: found.label ?? null }
          : null,
      };
    }
    return null;
  };

  const mutedFor = async (args: {
    kindId: string;
    systemId: string | null;
    environmentId: string | null;
  }): Promise<MuteRef | null> => {
    const resolved = await resolveMute(args);
    return resolved?.mute ?? null;
  };

  /**
   * Ask the mute sources again about one open problem that a mute silenced.
   * The same mute still covering it: nothing changes. Another mute covering it:
   * it stays silent under that one. No mute: one "still-open". A source that
   * fails leaves the problem silent (never a "still-open" by mistake); the
   * sweep asks again.
   */
  const reconcileMutedRow = async ({
    runtime,
    row,
  }: {
    runtime: ProblemsRuntime;
    row: {
      id: string;
      kindId: string;
      systemId: string | null;
      environmentId: string | null;
      mutedByKind: string | null;
      mutedById: string | null;
    };
  }): Promise<void> => {
    if (row.mutedByKind === null || row.mutedById === null) return;
    const expected = { kind: row.mutedByKind, id: row.mutedById };
    let now: ResolvedMute | null;
    try {
      now = await resolveMute({
        kindId: row.kindId,
        systemId: row.systemId,
        environmentId: row.environmentId,
      });
    } catch (error) {
      runtime.logger.warn(
        `[problems] asking the mute sources about problem ${row.id} failed; it stays silent: ${String(error)}`,
      );
      return;
    }
    if (now && now.mute.kind === expected.kind && now.mute.id === expected.id) return;
    const result = await runtime.store.applyUnmute({
      problemId: row.id,
      now: runtime.now(),
      stillMuted: now?.mute ?? null,
      expected,
      muteLink: now?.link ?? null,
    });
    await afterCommit({ runtime, result });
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
      ...(withLinkTypes ? registry.muteGates().map(({ gate }) => gate) : []),
    ];
    return resolveGateFacts({ auth: auth ?? runtime.auth, user, gates });
  };

  /** Fill in the responder names of summaries (one lookup for the distinct ids). */
  const withResponderNames = async <T extends ProblemSummary>({
    runtime,
    summaries,
  }: {
    runtime: ProblemsRuntime;
    summaries: T[];
  }): Promise<T[]> => {
    const ids = [
      ...new Set(summaries.flatMap((s) => (s.responderUserId ? [s.responderUserId] : []))),
    ];
    if (ids.length === 0) return summaries;
    let names = new Map<string, string | null>();
    try {
      names = await runtime.userNames({ ids });
    } catch (error) {
      runtime.logger.warn(`[problems] resolving responder names failed: ${String(error)}`);
    }
    return summaries.map((s) =>
      s.responderUserId ? { ...s, responderName: names.get(s.responderUserId) ?? null } : s,
    );
  };

  const clausesFor = (facts: ProblemGateFacts) =>
    buildProblemScopeClauses({
      kinds: registry.kinds().map((k) => ({ id: k.kind.id, gate: k.kind.gate })),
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

  /**
   * The key and evidence of a stored problem as the API returns them: carried
   * to the kind's CURRENT schema version when the kind is registered here (a
   * row stored by an older release of the kind), otherwise as stored. A shape
   * that no longer migrates is returned as stored rather than failing the page.
   */
  const readStoredShape = async ({
    row,
    runtime,
  }: {
    row: ProblemRow;
    runtime: ProblemsRuntime;
  }) => {
    const kind = registry.kind(row.kindId)?.kind;
    const raw = {
      key: row.key,
      evidenceAtOpen: row.evidenceAtOpen,
      evidenceAtClose: row.evidenceAtClose,
      evidenceLatest: row.evidenceLatest,
    };
    if (!kind) return raw;
    try {
      const evidence = (data: Record<string, unknown>) =>
        kind.migrateEvidence({ version: row.evidenceVersion, data });
      return {
        key: row.keyVersion === kind.keyVersion ? row.key : await kind.readKey({ version: row.keyVersion, data: row.key }),
        evidenceAtOpen: await evidence(row.evidenceAtOpen),
        evidenceAtClose: row.evidenceAtClose === null ? null : await evidence(row.evidenceAtClose),
        evidenceLatest: await evidence(row.evidenceLatest),
      };
    } catch (error) {
      runtime.logger.warn(`[problems] could not migrate stored data of problem ${row.id}: ${String(error)}`);
      return raw;
    }
  };

  /**
   * The story to store. A malformed one is a bug in the kind, but the problem
   * itself is real: it is stored without a story (the page shows its summary)
   * instead of getting lost.
   */
  const storyOf = ({
    runtime,
    kindId,
    input,
  }: {
    runtime: ProblemsRuntime;
    kindId: string;
    input: ProblemStoryInput | undefined;
  }): ProblemStory | undefined => {
    if (!input) return undefined;
    try {
      return normalizeStory({ story: input });
    } catch (error) {
      runtime.logger.warn(
        `[problems] the story of a "${kindId}" problem is malformed and was left out: ${extractErrorMessage(error)}`,
      );
      return undefined;
    }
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
          const key = kind.key.validate(input.key);
          const evidence = kind.evidence.validate(input.evidence);
          const story = storyOf({ runtime, kindId: kind.id, input: input.story });
          const identity = {
            kindId: kind.id,
            dedupeKey: kind.dedupeKey(key),
            key,
            keyVersion: kind.key.version,
            gateId: kind.gateId(key),
            systemId: kind.systemId(key),
            environmentId: kind.environmentId(key),
          };
          const now = runtime.now();
          const resolved =
            input.condition === "bad"
              ? await resolveMute({
                  kindId: kind.id,
                  systemId: identity.systemId,
                  environmentId: identity.environmentId,
                })
              : null;
          const result = await runtime.store.applyReport({
            identity,
            report: {
              ...(input.condition === "bad"
                ? { condition: "bad" as const, severity: input.severity }
                : { condition: "clear" as const }),
              title: input.title,
              summary: plainProblemSummary({ summary: input.summary }),
              evidence,
              evidenceVersion: kind.evidence.version,
              ...(story ? { story } : {}),
              // A source whose clock runs ahead (a satellite) would otherwise make
              // every correct report of the others look old.
              observedAt: new Date(Math.min(input.observedAt.getTime(), now.getTime())),
              recoveryMs: clampRecoveryMs({
                recoveryMs: input.recoveryMs ?? kind.recovery.defaultMs,
              }),
              flapLookbackMs: input.flapLookbackMs ?? kind.flap.lookbackMs,
              ...(input.alreadyOngoing === undefined ? {} : { alreadyOngoing: input.alreadyOngoing }),
            },
            kind: { clear: kind.recovery.clear, notifyOnDeescalate: kind.notifyOnDeescalate },
            migrateEvidence: async ({ version, data }) => {
              const migrated = await kind.evidence.migrateRecord({ version, data });
              return migrated.data as Record<string, unknown>;
            },
            ...(input.sourceEventId === undefined ? {} : { sourceEventId: input.sourceEventId }),
            mutedNow: resolved?.mute ?? null,
            now,
            muteLink: resolved?.link ?? null,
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
          return runtime.store.deleteForSubject({
            kindId: kind.id,
            match,
            announce: runtime.announceRemoved,
          });
        },
        listActiveKeys: async () => {
          const runtime = await runtimeReady;
          const rows = await runtime.store.activeKeys({ kindId: kind.id });
          return Promise.all(
            rows.map(({ keyVersion, key }) =>
              kind.key.parse({ version: keyVersion, data: key }),
            ),
          );
        },
        closeActive: async ({ key, reason, story }) => {
          const runtime = await runtimeReady;
          const result = await runtime.store.closeActive({
            kindId: kind.id,
            dedupeKey: kind.dedupeKey(kind.key.validate(key)),
            reason,
            story: storyOf({ runtime, kindId: kind.id, input: story }),
            now: runtime.now(),
          });
          await afterCommit({ runtime, result });
          return result.problemId !== null;
        },
        findActive: async (rawKey) => {
          const runtime = await runtimeReady;
          const key = kind.key.validate(rawKey);
          const row = await runtime.store.findActive({
            kindId: kind.id,
            dedupeKey: kind.dedupeKey(key),
          });
          return row ? rowToSummary({ row, labels }) : null;
        },
        findActiveMany: async (rawKeys) => {
          const runtime = await runtimeReady;
          const dedupeKeys = rawKeys.map((rawKey) =>
            kind.dedupeKey(kind.key.validate(rawKey)),
          );
          const rows = await runtime.store.findActiveMany({
            kindId: kind.id,
            dedupeKeys: [...new Set(dedupeKeys)],
          });
          const byKey = new Map(rows.map((row) => [row.dedupeKey, row]));
          const found = new Map<string, ProblemSummary>();
          for (const dedupeKey of dedupeKeys) {
            const row = byKey.get(dedupeKey);
            if (row) found.set(dedupeKey, rowToSummary({ row, labels }));
          }
          return found;
        },
        findActiveEvidence: async (rawKey) => {
          const runtime = await runtimeReady;
          const row = await runtime.store.findActive({
            kindId: kind.id,
            dedupeKey: kind.dedupeKey(kind.key.validate(rawKey)),
          });
          return row
            ? kind.evidence.parse({ version: row.evidenceVersion, data: row.evidenceLatest })
            : null;
        },
        correctWording: async ({ key, correct }) => {
          const runtime = await runtimeReady;
          return runtime.store.correctWording({
            kindId: kind.id,
            ...(key === undefined
              ? {}
              : { dedupeKey: kind.dedupeKey(kind.key.validate(key)) }),
            correct: storedCorrection({ kind, correct }),
          });
        },
        dedupeKeyOf: ({ key }) => kind.dedupeKey(kind.key.validate(key)),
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
            linkTypeId: linkType.id,
            objectId,
            label: label ?? null,
            now: runtime.now(),
          });
        },
        unlink: async ({ problemId, objectId }) => {
          const runtime = await runtimeReady;
          await runtime.store.unlink({ problemId, linkTypeId: linkType.id, objectId });
        },
        assertReadable: async ({ problemIds, actor }) => {
          const unique = [...new Set(problemIds)];
          const { readable } = await readableRows({ problemIds: unique, actor });
          const ok = new Set(readable.map((row) => row.id));
          const denied = unique.filter((id) => !ok.has(id));
          if (denied.length > 0) {
            throw new ORPCError("FORBIDDEN", {
              message: "You cannot read one of these problems.",
              data: { problemIds: denied },
            });
          }
        },
        listLinked: async ({ objectId, actor }) => {
          const runtime = await runtimeReady;
          const ids = await runtime.store.linkedProblemIds({
            linkTypeId: linkType.id,
            objectId,
          });
          const { readable } = await readableRows({ problemIds: ids, actor });
          return readable
            .toSorted((a, b) => b.openedAt.getTime() - a.openedAt.getTime())
            .map((row) => rowToSummary({ row, labels }));
        },
        deleteForObject: async ({ objectId }) => {
          const runtime = await runtimeReady;
          await runtime.store.deleteLinksForObject({ linkTypeId: linkType.id, objectId });
        },
      };
    },

    muteHandle({ muteKind }: { muteKind: string }): ProblemMuteHandle {
      return {
        ended: async ({ muteId }) => {
          const runtime = await runtimeReady;
          const rows = await runtime.store.mutedActive({ muteKind, muteId });
          for (const row of rows) {
            await reconcileMutedRow({ runtime, row });
          }
        },
      };
    },

    /**
     * The sweep: ask the mute sources again about every open, silenced
     * problem, so a mute that ended without anyone calling `ended` (a window
     * deleted, a call that failed) still sends its "still-open". Returns how
     * many problems were looked at. Reads them `limit` at a time and looks at
     * all of them, so one that stays muted never keeps another from its turn.
     */
    async reconcileMutes({ limit }: { limit: number }): Promise<number> {
      const runtime = await runtimeReady;
      let looked = 0;
      let afterId: string | undefined;
      for (;;) {
        const rows = await runtime.store.mutedOpen({
          limit,
          ...(afterId === undefined ? {} : { afterId }),
        });
        for (const row of rows) {
          await reconcileMutedRow({ runtime, row });
        }
        looked += rows.length;
        afterId = rows.at(-1)?.id;
        if (rows.length < limit) return looked;
      }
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
          ...(input.withoutSystem ? { withoutSystem: true } : {}),
          ...(input.search ? { search: input.search } : {}),
          ...(input.changedSince ? { changedSince: input.changedSince } : {}),
        },
        limit: input.limit,
        offset: input.offset,
      });
      return {
        problems: await withResponderNames({
          runtime,
          summaries: rows.map((row) => rowToSummary({ row, labels })),
        }),
        total,
      };
    },

    async listRecurringProblems({
      user,
      auth,
      input,
    }: {
      user: AuthUser | undefined;
      auth: Pick<AuthService, "resolveReadScope">;
      input: ListRecurringProblemsInput;
    }): Promise<ListRecurringProblemsOutput> {
      const runtime = await runtimeReady;
      const facts = await factsFor({ runtime, user, auth, withLinkTypes: false });
      const since = new Date(runtime.now().getTime() - input.days * DAY_MS);
      const groups = await runtime.store.recurring({
        clauses: clausesFor(facts),
        ...(input.systemIds ? { systemIds: input.systemIds } : {}),
        since,
        minOpens: input.minOpens,
        limit: MAX_RECURRING,
      });
      return {
        items: groups.map((group) => ({
          key: `${group.kindId}:${group.dedupeKey}`,
          title: group.latestTitle,
          opens: group.opens,
          lastOpenedAt: group.lastOpenedAt.toISOString(),
          href: problemHref({ problemId: group.latestId }),
        })),
      };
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
      const canReadLink = ({ linkTypeId, objectId }: { linkTypeId: string; objectId: string }) => {
        const type = registry.linkType(linkTypeId)?.linkType;
        return type !== undefined && canReadRef({ gate: type.gate, gateId: objectId, facts });
      };
      const canReadMute = ({ muteKind, muteId }: { muteKind: string; muteId: string }) => {
        const gate = registry.muteGate(muteKind);
        return gate !== undefined && canReadRef({ gate, gateId: muteId, facts });
      };
      const readableLabels = new Set(
        links.flatMap((link) => (link.label && canReadLink(link) ? [link.label] : [])),
      );
      const windows = rowWindows(row);
      const [summary, ...previousNamed] = await withResponderNames({
        runtime,
        summaries: [
          rowToSummary({ row, labels }),
          ...previous.map((p) => rowToSummary({ row: p, labels })),
        ],
      });
      const stored = await readStoredShape({ row, runtime });
      return {
        ...summary!,
        ...stored,
        story: effectiveStory({ row }),
        storyAtOpen: row.storyAtOpen,
        hasStory: effectiveStoryOrNull({ row }) !== null,
        recoveryMs: windows.recoveryMs,
        flapLookbackMs: windows.flapLookbackMs,
        stableMs: windows.stableMs,
        mutedBy:
          row.mutedByKind && row.mutedById
            ? {
                kind: row.mutedByKind,
                id: canReadMute({ muteKind: row.mutedByKind, muteId: row.mutedById })
                  ? row.mutedById
                  : "",
              }
            : null,
        events: events.rows.map((event) => ({
          seq: event.seq,
          at: event.at,
          type: event.type,
          severity: event.severity,
          note: eventNoteFor({ event, readableLabels, canReadLink, canReadMute }),
        })),
        eventsTruncated: events.truncated,
        previousOccurrences: previousNamed,
        links: links.flatMap((link) => {
          const type = registry.linkType(link.linkTypeId)?.linkType;
          if (!type || !canReadLink(link)) return [];
          return [
            {
              linkTypeId: link.linkTypeId,
              linkTypeLabel: resolveText(type.label),
              objectId: link.objectId,
              label: link.label,
              href: type.href(link.objectId),
              createdAt: link.createdAt,
            },
          ];
        }),
      };
    },

    /** The problems that are not over, for on-call paging (service callers only). */
    async listActiveProblems(input: { problemIds?: string[]; afterId?: string }) {
      const { store } = await runtimeReady;
      return store.activeForPaging(input);
    },

    listProblemKinds(): ProblemKindInfo[] {
      return registry
        .kinds()
        .map(({ kind }) => ({
          kindId: kind.id,
          ownerPluginId: kind.ownerPluginId,
          label: resolveText(kind.label),
          description: resolveText(kind.description),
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
      return {
        problems: await withResponderNames({
          runtime,
          summaries: rows.map((row) => rowToSummary({ row, labels })),
        }),
        total,
      };
    },

    /**
     * Set or clear the responder of a problem. The caller's assign-responders
     * rule is enforced by the procedure; here the problem's kind read gate
     * decides (not found and not readable look the same). The new responder
     * must be an existing user.
     */
    async setProblemResponder({
      user,
      auth,
      id,
      userId,
      onlyIfUnset,
    }: {
      user: AuthUser | undefined;
      auth: Pick<AuthService, "resolveReadScope">;
      id: string;
      userId: string | null;
      onlyIfUnset: boolean;
    }): Promise<SetProblemResponderOutput> {
      const runtime = await runtimeReady;
      const facts = await factsFor({ runtime, user, auth, withLinkTypes: false });
      const row = await runtime.store.getRow({ problemId: id });
      if (
        !row ||
        !canAssignResponder({
          kinds: registry.kinds().map((k) => k.kind),
          facts,
          row: { kindId: row.kindId, gateId: row.gateId },
        })
      ) {
        throw new ORPCError("NOT_FOUND", { message: "Problem not found" });
      }
      let name: string | null = null;
      if (userId !== null) {
        const known = await runtime.userNames({ ids: [userId] });
        name = known.get(userId) ?? null;
        if (name === null) {
          throw new ORPCError("BAD_REQUEST", { message: "The responder is not a known user." });
        }
      }
      const result = await runtime.store.setResponder({
        problemId: id,
        userId,
        onlyIfUnset,
        byPerson: user?.type === "user",
        note: () => (name === null ? "Nobody is handling it" : `${name} is handling it`),
        now: runtime.now(),
      });
      if (!result) throw new ORPCError("NOT_FOUND", { message: "Problem not found" });
      return { status: result.change, responderUserId: result.responderUserId };
    },

    /**
     * Home: who is handling each system's current problems (names resolved):
     * the responder of the most severe problem plus how many other people
     * handle the system's other problems.
     */
    async respondersOfSystems({
      systemIds,
    }: {
      systemIds: string[];
    }): Promise<Map<string, { userId: string; name: string; others: number }>> {
      const runtime = await runtimeReady;
      const rows = await runtime.store.responderRowsBySystem({ systemIds });
      const summary = summarizeSystemResponders({ rows });
      if (summary.size === 0) return new Map();
      const names = await runtime.userNames({
        ids: [...new Set([...summary.values()].map((s) => s.userId))],
      });
      const out = new Map<string, { userId: string; name: string; others: number }>();
      for (const [systemId, { userId, others }] of summary) {
        const name = names.get(userId);
        if (name) out.set(systemId, { userId, name, others });
      }
      return out;
    },

    /** A deleted user is no longer anyone's responder. */
    async clearResponderOf({ userId }: { userId: string }): Promise<number> {
      const runtime = await runtimeReady;
      return runtime.store.clearResponder({ userId });
    },
  };
}

export type ProblemsService = ReturnType<typeof createProblemsService>;
