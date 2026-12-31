import { pluginMetadata } from "@checkstack/problems-common";
import { createExtensionPoint, createServiceRef, type AuthUser } from "@checkstack/backend-api";
import type { Text } from "@checkstack/common";
import type {
  ProblemEventType,
  ProblemEvidence,
  ProblemGate,
  ProblemKey,
  ProblemKind,
  ProblemLinkType,
  ProblemMessage,
  ProblemSeverity,
  ProblemState,
  ProblemStory,
  ProblemStoryInput,
  ProblemSummary,
} from "@checkstack/problems-common";

/** A problem as a kind's `notify` callback sees it, typed from the kind. */
export interface ProblemSnapshot<
  TKey extends ProblemKey,
  TEvidence extends ProblemEvidence,
> {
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
  /**
   * The plain-language story to show now (the newest while open, the closing
   * one afterwards; a default built from title and summary when the kind sends
   * none), with the platform's `trend`. Use its `headline` in notifications.
   */
  story: ProblemStory;
  /** The permalink page path (`/problems/<id>`). */
  href: string;
}

/** What the platform hands a kind when one of its messages is due. */
export interface ProblemNotifyContext<
  TKey extends ProblemKey,
  TEvidence extends ProblemEvidence,
> {
  message: ProblemMessage;
  problem: ProblemSnapshot<TKey, TEvidence>;
  /**
   * Pass to `notifyFollowers({ idempotencyKey })`: a retry after a crash
   * between the send and the outbox stamp then sends nothing twice.
   */
  idempotencyKey: string;
  /** "came back 6 times in 2 h" for `recovered` / `flapping`, else null. */
  flapSummary: string | null;
  /**
   * Kinds with `defaultFollowers: "gate-rule-holders"`: the users holding the
   * gate's rules. Pass as `notifyFollowers({ defaultFollowerUserIds })` so
   * admins hear about platform problems without a follow (a mute still wins).
   */
  defaultFollowerUserIds: string[];
}

export interface ProblemKindRegistration<
  TKey extends ProblemKey,
  TEvidence extends ProblemEvidence,
> {
  /**
   * Send one message. Called by the outbox dispatcher only for messages that
   * are due under the flap and mute rules, at least once (retried on error).
   * Omit for kinds that do not notify.
   */
  notify?: (context: ProblemNotifyContext<TKey, TEvidence>) => Promise<void>;
}

interface ProblemReportBase<
  TKey extends ProblemKey,
  TEvidence extends ProblemEvidence,
> {
  key: TKey;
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

/**
 * The trouble is present. The `story` is REQUIRED: the plain-language
 * headline, the grouped findings (stable ids) and the links, written by the
 * owning kind at report time. The platform validates and size-caps it, stores
 * it at open, as latest and at close, and computes the trend. Build texts with
 * `defineMessages` + `toStoredText`.
 */
export interface ProblemBadReportInput<
  TKey extends ProblemKey,
  TEvidence extends ProblemEvidence,
> extends ProblemReportBase<TKey, TEvidence> {
  condition: "bad";
  severity: ProblemSeverity;
  story: ProblemStoryInput;
}

/**
 * The trouble is gone (edge kinds). A `clear` may omit the story: the platform
 * then keeps the latest story the problem already has, and freezes exactly
 * that as the story at close. Send one only when the closing state reads
 * differently from the last bad report (for example "the last failed step").
 * It has no severity: the problem keeps the one of its last bad report.
 */
export interface ProblemClearReportInput<
  TKey extends ProblemKey,
  TEvidence extends ProblemEvidence,
> extends ProblemReportBase<TKey, TEvidence> {
  condition: "clear";
  /** Ignored; accepted so one object can serve both conditions. */
  severity?: ProblemSeverity;
  story?: ProblemStoryInput;
}

export type ProblemReportInput<
  TKey extends ProblemKey,
  TEvidence extends ProblemEvidence,
> =
  | ProblemBadReportInput<TKey, TEvidence>
  | ProblemClearReportInput<TKey, TEvidence>;

export interface ProblemReportResult {
  /** The problem the report applied to, or null (a clear with nothing open). */
  problemId: string | null;
  /** Its permalink page path, or null. */
  href: string | null;
  state: ProblemState | null;
}

/**
 * The wording of one stored problem: everything in it that may name a record.
 * See {@link ProblemKindHandle.correctWording}.
 */
export interface ProblemStoredWording<
  TKey extends ProblemKey,
  TEvidence extends ProblemEvidence,
> {
  key: TKey;
  title: string;
  evidenceAtOpen: TEvidence;
  evidenceLatest: TEvidence;
  evidenceAtClose: TEvidence | null;
}

/** The corrected wording of a problem. */
export interface ProblemCorrectedWording<TEvidence extends ProblemEvidence> {
  title: string;
  /** The title the problem opened with: the note of its "opened" timeline entry. */
  openedTitle: string;
  evidenceAtOpen: TEvidence;
  evidenceLatest: TEvidence;
  evidenceAtClose: TEvidence | null;
  /** Applied to every value of the stored stories' sentences. */
  storyText: (value: string) => string;
}

/** What registering a kind returns: everything the kind's plugin does with problems. */
export interface ProblemKindHandle<
  TKey extends ProblemKey,
  TEvidence extends ProblemEvidence,
> {
  /** Report the condition of one key. Idempotent on `sourceEventId`. */
  report(
    input: ProblemReportInput<TKey, TEvidence>,
  ): Promise<ProblemReportResult>;
  /**
   * Delete every problem of this kind whose key contains `match` (e.g. the
   * subject was deleted: `{ satelliteId }`). Returns the number deleted.
   */
  deleteForSubject(match: Partial<TKey>): Promise<number>;
  /**
   * The keys of all problems of this kind that are not closed. For a source
   * that checks whether it still watches them (see {@link closeActive}).
   */
  listActiveKeys(): Promise<TKey[]>;
  /**
   * Close the open problem of `key` because its source no longer watches it (a
   * paused check, a turned-off rule), so no report can ever clear it. The
   * problem and its timeline stay as history, `reason` is its closing note, and
   * whoever was told about it gets the `recovered` message: word it for this
   * case when the latest evidence still shows the trouble. Nobody saw it
   * recover, so the next bad report opens a NEW problem, however soon it comes.
   * Pass a `story` when the closing state reads differently from the last bad
   * report; without one the last story stays. Returns whether one was open. Use {@link deleteForSubject} when the subject itself is gone.
   */
  closeActive(args: { key: TKey; reason: string; story?: ProblemStoryInput }): Promise<boolean>;
  /** The problem of `key` that is not closed, if any. */
  findActive(key: TKey): Promise<ProblemSummary | null>;
  /**
   * {@link findActive} for many keys in ONE query (no N+1). The result maps the
   * dedupe key of each key that has an open problem (see {@link dedupeKeyOf})
   * to that problem; a key without an open problem is absent.
   */
  findActiveMany(keys: readonly TKey[]): Promise<Map<string, ProblemSummary>>;
  /** The newest evidence of the problem of `key` that is not closed, if any. */
  findActiveEvidence(key: TKey): Promise<TEvidence | null>;
  /**
   * Correct the stored wording of problems whose source could not name a record
   * when it reported: title, evidence, stories and the "opened" note. Nothing
   * else changes and nobody is notified. With `key`, only the problem of that
   * key that is not closed; without it every problem of the kind, closed ones
   * too (for a one-time upgrade step). `correct` returns null to leave a problem
   * as it is, and must give the same answer when asked twice. Returns how many
   * problems changed.
   */
  correctWording(args: {
    key?: TKey;
    correct: (
      stored: ProblemStoredWording<TKey, TEvidence>,
    ) => ProblemCorrectedWording<TEvidence> | null;
  }): Promise<number>;
  /** The dedupe key of `key`: the lookup key of {@link findActiveMany}'s result. */
  dedupeKeyOf(args: { key: TKey }): string;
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

/** What registering a link type returns. */
export interface ProblemLinkHandle {
  link(args: {
    problemId: string;
    objectId: string;
    label?: string;
  }): Promise<void>;
  unlink(args: { problemId: string; objectId: string }): Promise<void>;
  /**
   * Throw FORBIDDEN unless `actor` may read every problem (its kind's gate).
   * Call it with the ACTING principal (the user, or an automation's service
   * account) before linking.
   */
  assertReadable(args: {
    problemIds: string[];
    actor: AuthUser;
  }): Promise<void>;
  /** Problems linked to `objectId` that `actor` may read (kind gates applied). */
  listLinked(args: {
    objectId: string;
    actor: AuthUser;
  }): Promise<ProblemSummary[]>;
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
  noun: Text;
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
  /**
   * Who may read one mute object (the mute id is the object id). The problem
   * timeline names the mute only to them; everybody else reads that the
   * problem was silenced, not by what. Defaults to the gate of `linkType`;
   * without either, nobody is shown the name.
   */
  gate?: ProblemGate;
}

export interface ProblemMuteHandle {
  /**
   * Something about a mute changed (window closed, incident resolved,
   * suppression turned off, systems removed). Call it AFTER the change is
   * committed: every open problem it silenced is asked again, and one that no
   * mute covers anymore sends one "still-open" (a problem another mute still
   * covers stays silent). Problems the same mute still covers are untouched,
   * so calling it on any change is safe. A minutely sweep does the same for
   * changes nobody reported.
   */
  ended(args: { muteId: string }): Promise<void>;
}

/** Arguments of {@link ProblemKindExtensionPoint.register}. */
export type ProblemKindRegisterInput<
  TKey extends ProblemKey,
  TEvidence extends ProblemEvidence,
> = { kind: ProblemKind<TKey, TEvidence> } & ProblemKindRegistration<
  TKey,
  TEvidence
>;

/** Register the problem kinds a plugin owns (the kind's plugin id must match). */
export interface ProblemKindExtensionPoint {
  register<TKey extends ProblemKey, TEvidence extends ProblemEvidence>(
    input: ProblemKindRegisterInput<TKey, TEvidence>,
  ): ProblemKindHandle<TKey, TEvidence>;
}

/** Arguments of {@link ProblemLinkTypeExtensionPoint.register}. */
export type ProblemLinkTypeRegisterInput = {
  linkType: ProblemLinkType;
} & ProblemLinkTypeRegistration;

/** Register the link types a plugin owns (objects a problem can be linked to). */
export interface ProblemLinkTypeExtensionPoint {
  register(input: ProblemLinkTypeRegisterInput): ProblemLinkHandle;
}

/** Contribute a mute source (maintenance windows, incident suppression). */
export interface ProblemMuteSourceExtensionPoint {
  register(source: ProblemMuteSource): ProblemMuteHandle;
}

/** Who may read a problem, for a plugin that hands problems on to somebody else. */
export interface ProblemGateReader {
  /**
   * The gate of the kind and the object id it checks for `key`. Undefined when
   * no such kind is registered or `key` is not one of its keys: treat the
   * problem as one nobody but an administrator may read.
   */
  gateOf(args: {
    kindId: string;
    key: ProblemKey;
  }): { gate: ProblemGate; gateId: string } | undefined;
}

/** The registered problem kinds' read gates. */
export const problemGateReaderRef = createServiceRef<ProblemGateReader>({
  plugin: pluginMetadata,
  id: "gateReader",
});

/** Register problem kinds. */
export const problemKindExtensionPoint =
  createExtensionPoint<ProblemKindExtensionPoint>({
    plugin: pluginMetadata,
    id: "kind",
    contributions: { register: { ids: "qualified", idAt: "kind.id" } },
    description: "Register problem kinds.",
    since: "1.0.0",
  });

/** Register problem link types. */
export const problemLinkTypeExtensionPoint =
  createExtensionPoint<ProblemLinkTypeExtensionPoint>({
    plugin: pluginMetadata,
    id: "linkType",
    contributions: { register: { ids: "qualified", idAt: "linkType.id" } },
    description: "Register problem link types.",
    since: "1.0.0",
  });

/** Register problem mute sources. */
export const problemMuteSourceExtensionPoint =
  createExtensionPoint<ProblemMuteSourceExtensionPoint>({
    plugin: pluginMetadata,
    id: "muteSource",
    contributions: { register: { ids: "local" } },
    description: "Register problem mute sources.",
    since: "1.0.0",
  });
