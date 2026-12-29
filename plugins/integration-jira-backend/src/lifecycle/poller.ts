/**
 * The Jira issue-lifecycle poller.
 *
 * Runs as ONE cluster-wide recurring queue job. Each tick:
 *
 *   1. derives the watch set - the distinct (connection, project) pairs that
 *      enabled automations reference through a Jira issue trigger;
 *   2. per watch (under an advisory lock, so overlapping ticks never double
 *      process), fetches issues updated since the stored cursor and diffs each
 *      against its stored snapshot;
 *   3. emits `issueChangedHook` for every real change, then stores the new
 *      snapshot and advances the cursor.
 *
 * Time windows use RELATIVE JQL (`updated >= -15m`), never absolute dates:
 * absolute JQL dates are interpreted in the Jira user's profile timezone,
 * which the platform cannot know. The window always overlaps the previous one
 * by a few minutes; already-processed issues are skipped by comparing their
 * `updated` timestamp with the stored snapshot.
 *
 * Delivery is at-least-once: the snapshot is written only AFTER the hook was
 * emitted, so a crash between the two re-emits that change on the next tick.
 *
 * Deletions never show up in a search, so a separate DELETION SWEEP re-fetches
 * the watch's snapshotted issues by id (every `SWEEP_INTERVAL_MS`, at most
 * `SWEEP_BATCH_PER_TICK` per tick). An id Jira no longer returns emits a
 * `deleted` event; an issue that moved to another project comes back with its
 * new project key and is diffed like any update (so it stops matching).
 */
import type { Logger } from "@checkstack/common";
import { countLabel, extractErrorMessage } from "@checkstack/common";
import {
  diffSnapshots,
  normalizeJiraIssue,
  type IssueSnapshot,
} from "./issue-snapshot";
import type { IssueLifecycleStore, WatchKey } from "./store";
import {
  buildIssueContextKey,
  type IssueChangedPayload,
} from "./triggers";

/** How far back the initial (silent) baseline import looks. */
export const BASELINE_LOOKBACK_DAYS = 90;
/** Cap on issues imported by one baseline: the most recently updated ones. */
export const BASELINE_MAX_ISSUES = 2000;
/** Cap on changed issues processed by one incremental poll (the rest follow next tick). */
export const MAX_ISSUES_PER_POLL = 500;
/**
 * Cap on result pages (up to 100 issues each) read by one query. Changed issues
 * are capped above; this ends a query whose pages hold only known issues.
 */
export const MAX_PAGES_PER_QUERY = 300;
/** Overlap added to every incremental window to absorb clock skew. */
export const WINDOW_OVERLAP_MINUTES = 2;
/**
 * A watch not polled for longer than this (all its automations were disabled,
 * or the platform was down) is re-baselined silently instead of replaying the
 * whole gap as a flood of events.
 */
export const STALE_WATCH_MS = 24 * 60 * 60 * 1000;
/** How often a full deletion sweep starts for a watch. */
export const SWEEP_INTERVAL_MS = 10 * 60 * 1000;
/** Max snapshotted issues the deletion sweep checks per tick per watch. */
export const SWEEP_BATCH_PER_TICK = 200;
/** Ids per bulk fetch (Jira's bulk fetch limit). */
const BULK_FETCH_SIZE = 100;

/** The slice of the Jira client the poller needs. */
export interface IssuePageSource {
  searchIssuesPage(args: {
    jql: string;
    next?: string;
    pageSize?: number;
  }): Promise<{ issues: unknown[]; next?: string }>;
  getIssuesByIds(ids: ReadonlyArray<string>): Promise<{ issues: unknown[] }>;
}

export interface PollWatchArgs {
  watch: WatchKey;
  client: IssuePageSource;
  store: IssueLifecycleStore;
  /** Jira base URL, for building browse links. */
  baseUrl: string;
  /** `occurredAt`: when Jira says it changed; an old change starts nothing. */
  emit: (
    payload: IssueChangedPayload,
    options?: { occurredAt?: Date },
  ) => Promise<void>;
  now: Date;
  logger: Logger;
}

export interface PollWatchResult {
  mode: "baseline" | "incremental";
  processed: number;
  emitted: number;
  /** Issues found deleted by this tick's sweep step. */
  deleted: number;
}

function quoteJql(value: string): string {
  return `"${value.replaceAll("\\", String.raw`\\`).replaceAll('"', String.raw`\"`)}"`;
}

/**
 * Pages through a JQL query, one page of normalized snapshots at a time. When
 * the last page says `hasMore`, the query was given up before its end.
 */
async function* fetchPages({
  client,
  jql,
  watch,
  logger,
}: Pick<PollWatchArgs, "client" | "watch" | "logger"> & {
  jql: string;
}): AsyncGenerator<{ snapshots: IssueSnapshot[]; hasMore: boolean }> {
  let next: string | undefined;
  for (let pages = 1; ; pages++) {
    const page = await client.searchIssuesPage({ jql, next });
    const snapshots = page.issues
      .map((raw) => normalizeJiraIssue(raw))
      .filter((s): s is IssueSnapshot => s !== undefined);
    const following = page.issues.length === 0 ? undefined : page.next;
    yield { snapshots, hasMore: following !== undefined };
    if (following === undefined) return;
    if (following === next || pages >= MAX_PAGES_PER_QUERY) {
      logger.warn(
        `Jira issue lifecycle: stopped reading ${watch.projectKey} on connection ${watch.connectionId} after ${countLabel({ count: pages, singular: "page" })}: ${
          following === next ? "Jira answered with the same page again" : "too many results"
        }`,
      );
      return;
    }
    next = following;
  }
}

async function baseline(args: PollWatchArgs): Promise<PollWatchResult> {
  const { watch, client, store, now, logger } = args;
  // Newest first, so the cap leaves out the issues least likely to change.
  const jql = `project = ${quoteJql(watch.projectKey)} AND updated >= -${BASELINE_LOOKBACK_DAYS}d ORDER BY updated DESC`;
  let processed = 0;
  for await (const { snapshots } of fetchPages({ client, jql, watch, logger })) {
    await store.upsertSnapshots({
      connectionId: watch.connectionId,
      snapshots,
    });
    processed += snapshots.length;
    if (processed >= BASELINE_MAX_ISSUES) break;
  }
  await store.saveCursor({
    ...watch,
    cursor: now,
    baselinedAt: now,
    polledAt: now,
  });
  logger.info(
    `Jira issue lifecycle: baselined ${processed} issue(s) of ${watch.projectKey} on connection ${watch.connectionId}`,
  );
  return { mode: "baseline", processed, emitted: 0, deleted: 0 };
}

/**
 * Decide what (if anything) to emit for one fetched issue.
 *
 * - Same `updated` as the stored snapshot: already processed - nothing.
 * - No stored snapshot, created after the baseline: a NEW issue -> `created`.
 * - No stored snapshot, created before the baseline: an old issue outside the
 *   baseline window. We cannot tell what changed, so it is snapshotted
 *   silently (its NEXT change will be diffed normally).
 * - Stored snapshot, but no TRACKED field changed (e.g. only a comment):
 *   snapshotted silently.
 * - Otherwise: `updated` with the diff.
 */
export function classifyIssue({
  previous,
  current,
  baselinedAt,
}: {
  previous: IssueSnapshot | undefined;
  current: IssueSnapshot;
  baselinedAt: Date;
}): { emit: "created" | "updated" | undefined; store: boolean } {
  if (previous && previous.updatedAt === current.updatedAt) {
    return { emit: undefined, store: false };
  }
  if (!previous) {
    const isNew = Date.parse(current.createdAt) >= baselinedAt.getTime();
    return { emit: isNew ? "created" : undefined, store: true };
  }
  const changes = diffSnapshots({ previous, current });
  return { emit: changes.fields.length > 0 ? "updated" : undefined, store: true };
}

export function buildIssueChangedPayload({
  event,
  connectionId,
  baseUrl,
  previous,
  current,
  contextIssueKey = current.issueKey,
}: {
  event: "created" | "updated" | "deleted";
  connectionId: string;
  baseUrl: string;
  previous: IssueSnapshot | undefined;
  /** For `deleted`: the last known state (same as `previous`). */
  current: IssueSnapshot;
  /** The key the event is scoped to, when it is not the current one. */
  contextIssueKey?: string;
}): IssueChangedPayload {
  return {
    event,
    connectionId,
    contextKey: buildIssueContextKey({ connectionId, issueKey: contextIssueKey }),
    issueKey: current.issueKey,
    issueUrl: `${baseUrl.replace(/\/$/, "")}/browse/${current.issueKey}`,
    projectKey: current.projectKey,
    summary: current.summary,
    status: current.status,
    issue: current,
    previous: previous ?? null,
    changes: diffSnapshots({ previous, current }),
  };
}

/**
 * Emit one classified change; returns how many events that took.
 *
 * Moving an issue to another project gives it a new key, while everything
 * earlier runs stored (the mirrored incident, wait steps) is scoped to the old
 * one. A move is therefore told twice: first under the old key, for automations
 * whose filter it left, then under the new key, for those it entered. The
 * trigger gates take only the one meant for them.
 */
async function emitChange({
  args,
  event,
  previous,
  current,
  options,
}: {
  args: PollWatchArgs;
  event: "created" | "updated";
  previous: IssueSnapshot | undefined;
  current: IssueSnapshot;
  options?: { occurredAt?: Date };
}): Promise<number> {
  const contextIssueKeys =
    previous && previous.issueKey !== current.issueKey
      ? [previous.issueKey, current.issueKey]
      : [current.issueKey];
  for (const contextIssueKey of contextIssueKeys) {
    await args.emit(
      buildIssueChangedPayload({
        event,
        connectionId: args.watch.connectionId,
        baseUrl: args.baseUrl,
        previous,
        current,
        contextIssueKey,
      }),
      options,
    );
  }
  return contextIssueKeys.length;
}

async function incremental(
  args: PollWatchArgs & {
    cursor: Date;
    baselinedAt: Date;
    sweepAfterIssueId: string | null;
    lastSweepCompletedAt: Date | null;
  },
): Promise<PollWatchResult> {
  const { watch, client, store, now, logger, cursor, baselinedAt } = args;
  const minutes =
    Math.max(0, Math.ceil((now.getTime() - cursor.getTime()) / 60_000)) +
    WINDOW_OVERLAP_MINUTES;
  const jql = `project = ${quoteJql(watch.projectKey)} AND updated >= -${minutes}m ORDER BY updated ASC`;

  let processed = 0;
  let changed = 0;
  let emitted = 0;
  let newestSeen = cursor.getTime();
  let capped = false;

  for await (const page of fetchPages({ client, jql, watch, logger })) {
    const previousById = await store.getSnapshots({
      connectionId: watch.connectionId,
      issueIds: page.snapshots.map((s) => s.issueId),
    });
    for (const current of page.snapshots) {
      const previous = previousById.get(current.issueId);
      const decision = classifyIssue({ previous, current, baselinedAt });
      if (decision.emit) {
        emitted += await emitChange({
          args,
          event: decision.emit,
          previous,
          current,
          options: { occurredAt: new Date(current.updatedAt) },
        });
      }
      if (decision.store) {
        changed++;
        // After the emit: a crash in between re-emits next tick (at-least-once).
        await store.upsertSnapshots({
          connectionId: watch.connectionId,
          snapshots: [current],
        });
      }
      newestSeen = Math.max(newestSeen, Date.parse(current.updatedAt));
      processed++;
    }
    capped = page.hasMore;
    // Only changed issues count. The window overlaps the previous one, so after
    // a mass edit it can start with more already processed issues than one poll
    // may handle; counting those would fetch the same ones on every tick.
    if (changed >= MAX_ISSUES_PER_POLL) break;
  }

  // Uncapped: everything up to `now` has been seen. Capped, here or
  // in `fetchPages` (ordered by `updated` ASC): resume from the newest processed
  // issue next tick.
  const nextCursor = capped ? new Date(newestSeen) : now;
  await store.saveCursor({ ...watch, cursor: nextCursor, baselinedAt, polledAt: now });

  const swept = await sweepDeletions({ ...args, baselinedAt });
  return {
    mode: "incremental",
    processed,
    emitted: emitted + swept.emitted,
    deleted: swept.deleted,
  };
}

/**
 * One step of the deletion sweep (see file header). Runs when a sweep is in
 * progress or the last full sweep is older than `SWEEP_INTERVAL_MS`.
 */
async function sweepDeletions(
  args: PollWatchArgs & {
    sweepAfterIssueId: string | null;
    lastSweepCompletedAt: Date | null;
    baselinedAt: Date;
  },
): Promise<{ emitted: number; deleted: number }> {
  const { watch, client, store, now, baselinedAt } = args;
  const due =
    args.sweepAfterIssueId !== null ||
    args.lastSweepCompletedAt === null ||
    now.getTime() - args.lastSweepCompletedAt.getTime() >= SWEEP_INTERVAL_MS;
  if (!due) return { emitted: 0, deleted: 0 };

  const ids = await store.listSnapshotIds({
    ...watch,
    afterIssueId: args.sweepAfterIssueId,
    limit: SWEEP_BATCH_PER_TICK,
  });
  let emitted = 0;
  let deleted = 0;

  for (let i = 0; i < ids.length; i += BULK_FETCH_SIZE) {
    const chunk = ids.slice(i, i + BULK_FETCH_SIZE);
    const [{ issues }, previousById] = await Promise.all([
      client.getIssuesByIds(chunk),
      store.getSnapshots({ connectionId: watch.connectionId, issueIds: chunk }),
    ]);
    const foundById = new Map(
      issues
        .map((raw) => normalizeJiraIssue(raw))
        .filter((s): s is IssueSnapshot => s !== undefined)
        .map((s) => [s.issueId, s]),
    );

    for (const issueId of chunk) {
      const previous = previousById.get(issueId);
      if (!previous) continue;
      const current = foundById.get(issueId);

      if (!current) {
        await args.emit(
          buildIssueChangedPayload({
            event: "deleted",
            connectionId: watch.connectionId,
            baseUrl: args.baseUrl,
            previous,
            current: previous,
          }),
        );
        await store.deleteSnapshots({ connectionId: watch.connectionId, issueIds: [issueId] });
        emitted++;
        deleted++;
        continue;
      }

      // Still there. Usually unchanged (the incremental poll already saw
      // it), but an issue MOVED to another project never appears in this
      // project's search - diff it here so it stops matching.
      const decision = classifyIssue({ previous, current, baselinedAt });
      if (decision.emit === "updated") {
        emitted += await emitChange({ args, event: "updated", previous, current });
      }
      if (decision.store) {
        await store.upsertSnapshots({ connectionId: watch.connectionId, snapshots: [current] });
      }
    }
  }

  const finished = ids.length < SWEEP_BATCH_PER_TICK;
  await store.saveSweepState({
    ...watch,
    sweepAfterIssueId: finished ? null : (ids.at(-1) ?? null),
    lastSweepCompletedAt: finished ? now : args.lastSweepCompletedAt,
  });
  return { emitted, deleted };
}

/** Poll ONE watch: baseline it on first sight (or when stale), else diff. */
export async function pollWatch(args: PollWatchArgs): Promise<PollWatchResult> {
  const cursor = await args.store.getCursor(args.watch);
  const stale =
    cursor !== undefined &&
    (cursor.lastPolledAt === null ||
      args.now.getTime() - cursor.lastPolledAt.getTime() > STALE_WATCH_MS);
  if (!cursor || stale) return baseline(args);
  return incremental({
    ...args,
    cursor: cursor.cursor,
    baselinedAt: cursor.baselinedAt,
    sweepAfterIssueId: cursor.sweepAfterIssueId,
    lastSweepCompletedAt: cursor.lastSweepCompletedAt,
  });
}

// ─── Tick ─────────────────────────────────────────────────────────────────

export interface PollTickDeps {
  /** The distinct watches enabled automations currently reference. */
  listWatches(): Promise<WatchKey[]>;
  /** Build a client for a connection, or an error when it can't be loaded. */
  loadClient(
    connectionId: string,
  ): Promise<{ client: IssuePageSource; baseUrl: string } | { error: string }>;
  store: IssueLifecycleStore;
  /** Try to take the per-watch lock; null when another tick holds it. */
  tryLock(key: string): Promise<{ release(): Promise<void> } | null>;
  emit: PollWatchArgs["emit"];
  logger: Logger;
  now?: () => Date;
}

export function watchLockKey(watch: WatchKey): string {
  return `integration-jira:issue-poll:${watch.connectionId}:${watch.projectKey}`;
}

/** One poll tick over every watch. Errors are isolated per watch. */
export async function runPollTick(deps: PollTickDeps): Promise<void> {
  const watches = await deps.listWatches();
  for (const watch of watches) {
    const lock = await deps.tryLock(watchLockKey(watch));
    if (!lock) {
      deps.logger.debug(
        `Jira issue poll for ${watch.projectKey}@${watch.connectionId} still running elsewhere - skipping`,
      );
      continue;
    }
    try {
      const loaded = await deps.loadClient(watch.connectionId);
      if ("error" in loaded) {
        deps.logger.warn(`Jira issue poll skipped: ${loaded.error}`);
        continue;
      }
      await pollWatch({
        watch,
        client: loaded.client,
        baseUrl: loaded.baseUrl,
        store: deps.store,
        emit: deps.emit,
        now: deps.now?.() ?? new Date(),
        logger: deps.logger,
      });
    } catch (error) {
      const message = extractErrorMessage(error, "Unknown error");
      deps.logger.warn(
        `Jira issue poll failed for ${watch.projectKey}@${watch.connectionId}: ${message}`,
      );
      await deps.store.recordError({ ...watch, error: message }).catch(() => {
        // Best effort - the warning above is the primary signal.
      });
    } finally {
      await lock.release();
    }
  }
}
