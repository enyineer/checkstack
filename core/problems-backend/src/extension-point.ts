import { createExtensionPoint, type AuthUser } from "@checkstack/backend-api";
import type {
  ProblemEventType,
  ProblemEvidence,
  ProblemKey,
  ProblemKind,
  ProblemLinkType,
  ProblemMessage,
  ProblemSeverity,
  ProblemState,
  ProblemSummary,
} from "@checkstack/problems-common";

/** A problem as a kind's `notify` callback sees it, typed from the kind. */
export interface ProblemSnapshot<TKey extends ProblemKey, TEvidence extends ProblemEvidence> {
  id: string;
  kindId: string;
  key: TKey;
  title: string;
  summary: string | null;
  severity: ProblemSeverity;
  state: ProblemState;
  systemId: string | null;
  environmentId: string | null;
  openedAt: Date;
  closedAt: Date | null;
  flapCount: number;
  flapStartedAt: Date | null;
  occurrence: number;
  evidenceAtOpen: TEvidence;
  evidenceLatest: TEvidence;
  evidenceAtClose: TEvidence | null;
  /** The permalink page path (`/problems/<id>`). */
  href: string;
}

/** What the platform hands a kind when one of its messages is due. */
export interface ProblemNotifyContext<TKey extends ProblemKey, TEvidence extends ProblemEvidence> {
  message: ProblemMessage;
  problem: ProblemSnapshot<TKey, TEvidence>;
  /**
   * Pass to `notifyFollowers({ idempotencyKey })`: a retry after a crash
   * between the send and the outbox stamp then sends nothing twice.
   */
  idempotencyKey: string;
  /** "flapped 6 times in 2 h" for `recovered` / `flapping`, else null. */
  flapSummary: string | null;
  /**
   * Kinds with `defaultFollowers: "gate-rule-holders"`: the users holding the
   * gate's rules. Pass as `notifyFollowers({ defaultFollowerUserIds })` so
   * admins hear about platform problems without a follow (a mute still wins).
   */
  defaultFollowerUserIds: string[];
}

export interface ProblemKindRegistration<TKey extends ProblemKey, TEvidence extends ProblemEvidence> {
  /**
   * Send one message. Called by the outbox dispatcher only for messages that
   * are due under the flap and mute rules, at least once (retried on error).
   * Omit for kinds that do not notify.
   */
  notify?: (context: ProblemNotifyContext<TKey, TEvidence>) => Promise<void>;
}

export interface ProblemReportInput<TKey extends ProblemKey, TEvidence extends ProblemEvidence> {
  key: TKey;
  /** `bad`: the trouble is present. `clear`: it is gone (edge kinds). */
  condition: "bad" | "clear";
  severity: ProblemSeverity;
  title: string;
  summary?: string;
  /** What the source knows now; frozen at open and at close. */
  evidence: TEvidence;
  /** When the source observed it. Older observations than the last applied one are ignored. */
  observedAt: Date;
  /** Dedupe for redelivered jobs: the same id for the same key is applied once. */
  sourceEventId?: string;
  /** The source's own recovery time (per source override); default: the kind's. */
  recoveryMs?: number;
  /** Advanced: a fixed flap lookback instead of max(1 h, 4 R). */
  flapLookbackMs?: number;
  /**
   * Set when you know the condition was already present before this
   * observation, so its real start is unknown: e.g. a check that was already
   * failing before problems were tracked. A problem this report opens is
   * marked `backfilled` and shows its open time as "First seen". Ignored when
   * the report continues or reopens an existing problem.
   */
  alreadyOngoing?: boolean;
}

export interface ProblemReportResult {
  /** The problem the report applied to, or null (a clear with nothing open). */
  problemId: string | null;
  /** Its permalink page path, or null. */
  href: string | null;
  state: ProblemState | null;
}

/** What `register(kind)` returns: everything the kind's plugin does with problems. */
export interface ProblemKindHandle<TKey extends ProblemKey, TEvidence extends ProblemEvidence> {
  /** Report the condition of one key. Idempotent on `sourceEventId`. */
  report(input: ProblemReportInput<TKey, TEvidence>): Promise<ProblemReportResult>;
  /**
   * Delete every problem of this kind whose key contains `match` (e.g. the
   * subject was deleted: `{ satelliteId }`). Returns the number deleted.
   */
  deleteForSubject(match: Partial<TKey>): Promise<number>;
  /** The problem of `key` that is not closed, if any. */
  findActive(key: TKey): Promise<ProblemSummary | null>;
  /**
   * {@link findActive} for many keys in ONE query (no N+1). The result has one
   * entry per input key, in the same order: the open problem, or `null`.
   */
  findActiveMany(keys: readonly TKey[]): Promise<Array<ProblemSummary | null>>;
}

export interface ProblemLinkEvent {
  problemId: string;
  objectId: string;
  eventType: ProblemEventType;
  /** The timeline note ("Came back 18 min after recovering (flap 2)"). */
  note: string | null;
  title: string;
  href: string;
  idempotencyKey: string;
}

export interface ProblemLinkTypeRegistration {
  /**
   * Called (at least once, with an idempotency key) for each significant
   * lifecycle event of a linked problem, even while notifications are muted:
   * e.g. incidents append them to the timeline as internal updates.
   */
  onProblemEvent?: (event: ProblemLinkEvent) => Promise<void>;
}

/** What `registerLinkType` returns. */
export interface ProblemLinkHandle {
  link(args: { problemId: string; objectId: string; label?: string }): Promise<void>;
  unlink(args: { problemId: string; objectId: string }): Promise<void>;
  /**
   * Throw FORBIDDEN unless `actor` may read every problem (its kind's gate).
   * Call it with the ACTING principal (the user, or an automation's service
   * account) before linking.
   */
  assertReadable(args: { problemIds: string[]; actor: AuthUser }): Promise<void>;
  /** Problems linked to `objectId` that `actor` may read (kind gates applied). */
  listLinked(args: { objectId: string; actor: AuthUser }): Promise<ProblemSummary[]>;
  /** Remove every link to a deleted object. */
  deleteForObject(args: { objectId: string }): Promise<void>;
}

/**
 * A source of notification silence (maintenance windows, incident
 * suppression). Problems never import it; the owner contributes it.
 */
export interface ProblemMuteSource {
  /** Id within the plugin; the mute kind is `<pluginId>.<id>`. */
  id: string;
  /**
   * What one mute of this source is called in a sentence, lowercase, e.g.
   * "maintenance window" or "incident". The problem timeline reads
   * `Opened while silenced by the maintenance window "DB upgrade"`.
   */
  noun?: string;
  /**
   * The mute covering a problem right now (by its system/environment), or
   * null. Read it from shared storage: the platform asks again on any pod
   * (when a problem opens, when `ended` is called and in the minutely sweep),
   * and a problem is unmuted as soon as the answer is no longer this mute.
   * `label` names the mute object for the link below.
   */
  mutedFor(args: {
    kindId: string;
    systemId: string | null;
    environmentId: string | null;
  }): Promise<{ id: string; label?: string } | null>;
  /**
   * Optional: link every problem this source mutes to the mute's object (the
   * mute id is the object id), in the same transaction that mutes it. The link
   * type must be registered by the same plugin. Incidents use it so a problem
   * silenced by an incident shows in the incident's linked problems and its
   * lifecycle lands on the incident timeline.
   */
  linkType?: ProblemLinkType;
}

export interface ProblemMuteHandle {
  /**
   * Something about a mute changed (window closed, incident resolved,
   * suppression turned off, systems removed). Call it AFTER the change is
   * committed: every open problem it silenced is asked again, and one that no
   * mute covers any more sends one "still-open" (a problem another mute still
   * covers stays silent). Problems the same mute still covers are untouched,
   * so calling it on any change is safe. A minutely sweep does the same for
   * changes nobody reported.
   */
  ended(args: { muteId: string }): Promise<void>;
}

export interface ProblemsExtensionPoint {
  /** Register a kind THIS plugin owns (the kind's plugin id must match). */
  register<TKey extends ProblemKey, TEvidence extends ProblemEvidence>(
    kind: ProblemKind<TKey, TEvidence>,
    registration?: ProblemKindRegistration<TKey, TEvidence>,
  ): ProblemKindHandle<TKey, TEvidence>;
  /** Register a link type THIS plugin owns. */
  registerLinkType(
    linkType: ProblemLinkType,
    registration?: ProblemLinkTypeRegistration,
  ): ProblemLinkHandle;
  /** Contribute a mute source (maintenance, incident suppression). */
  registerMuteSource(source: ProblemMuteSource): ProblemMuteHandle;
  /**
   * The catalog contributes system deletions: problems of a deleted system
   * (every kind with a `systemId`) are deleted with it.
   */
  provideSystemDeletions(
    subscribe: (listener: (args: { systemId: string }) => Promise<void>) => void,
  ): void;
}

/** Register problem kinds, link types and mute sources. */
export const problemsExtensionPoint = createExtensionPoint<ProblemsExtensionPoint>(
  "problems.kinds",
);
