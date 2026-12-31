import type {
  CallRecord, FlowLanguage } from "@checkstack/voice-common";
import {
  index,
  integer,
  jsonb,
  pgTable,
  primaryKey,
  real,
  text,
  timestamp,
  uniqueIndex,
  boolean,
} from "drizzle-orm/pg-core";
import { sql } from "drizzle-orm";
import type {
  CallOutcome,
  CallStatus,
  FlowGraph,
  CompiledCallFlow,
  InterpreterState,
  PhoneCheckStage,
} from "@checkstack/voice-common";
import type { CallContext } from "./call-context";

/**
 * Call flows. `team_id` is the flow's SCOPE (null = global), fixed at
 * creation: it picks which team's default applies. Who may read or edit a flow
 * is the relation-tuple store keyed `voice.callFlow` / id, as for every
 * team-scopable resource. Exactly one default per scope (partial unique index).
 */
export const callFlows = pgTable(
  "call_flows",
  {
    id: text("id")
      .primaryKey()
      .$defaultFn(() => crypto.randomUUID()),
    name: text("name").notNull(),
    teamId: text("team_id"),
    isDefault: boolean("is_default").notNull().default(false),
    /** The language calls of this flow speak and listen in (`FLOW_LANGUAGES`). */
    language: text("language").$type<FlowLanguage>().notNull().default("en"),
    graph: jsonb("graph").$type<FlowGraph>().notNull(),
    createdAt: timestamp("created_at").notNull().defaultNow(),
    updatedAt: timestamp("updated_at").notNull().defaultNow(),
  },
  (table) => [
    index("call_flows_team_idx").on(table.teamId),
    uniqueIndex("call_flows_default_per_scope_idx")
      .on(sql`coalesce(${table.teamId}, '')`)
      .where(sql`${table.isDefault}`),
  ],
);

export type CallFlowRow = typeof callFlows.$inferSelect;

/** One line of a call's timeline, as `getCall` returns it. */
export type CallTimelineEntry = CallRecord["timeline"][number];

/**
 * One placed call. Everything needed to continue after any event lives here,
 * so any pod can handle the next provider event: the compiled flow that is
 * running, the interpreter state and the acknowledge handle to resolve.
 */
export const callRecords = pgTable(
  "call_records",
  {
    callId: text("call_id").primaryKey(),
    /** Notification the call carries, when it came from one. */
    notificationId: text("notification_id"),
    /** The person dialed: the key presser is identified by this. */
    userId: text("user_id").notNull(),
    providerId: text("provider_id").notNull(),
    toAddress: text("to_address").notNull(),
    flowId: text("flow_id"),
    locale: text("locale").notNull().default("en"),
    status: text("status").$type<CallStatus>().notNull().default("queued"),
    outcome: text("outcome").$type<CallOutcome>(),
    digits: jsonb("digits").$type<string[]>().notNull().default([]),
    timeline: jsonb("timeline")
      .$type<CallTimelineEntry[]>()
      .notNull()
      .default([]),
    compiledFlow: jsonb("compiled_flow").$type<CompiledCallFlow>().notNull(),
    interpreterState: jsonb("interpreter_state")
      .$type<InterpreterState>()
      .notNull(),
    variables: jsonb("variables")
      .$type<Record<string, string>>()
      .notNull()
      .default({}),
    /**
     * What the alert behind the call knows besides the spoken variables: the
     * ids of its system and problem, and the zone of its on-call schedule.
     * Null for calls stored before it.
     */
    context: jsonb("context").$type<CallContext>(),
    /** Acknowledge handle (`notification.interactive.acknowledge.actionId`). */
    ackActionId: text("ack_action_id"),
    strategyQualifiedId: text("strategy_qualified_id"),
    /** The acknowledge handle was resolved (or tried): never resolve twice. */
    ackResolvedAt: timestamp("ack_resolved_at"),
    /**
     * The call that announces this alert too, so it gets none of its own. Such
     * a row stays `queued` until that call ends, and then ends with it.
     */
    coveredBy: text("covered_by"),
    /** 1 for the first call, 2 and up for a redial (a row of its own). */
    attempt: integer("attempt").notNull().default(1),
    createdAt: timestamp("created_at").notNull().defaultNow(),
    updatedAt: timestamp("updated_at").notNull().defaultNow(),
  },
  (table) => [
    index("call_records_user_created_idx").on(table.userId, table.createdAt),
    index("call_records_notification_idx").on(table.notificationId),
    // The calls that have not ended: what is live or waiting on a number.
    index("call_records_open_idx")
      .on(table.toAddress)
      .where(
        sql`${table.status} in ('queued', 'placing', 'ringing', 'answered')`,
      ),
    // The stuck-call sweep and the retention job read by age.
    index("call_records_open_updated_idx")
      .on(table.updatedAt)
      .where(
        sql`${table.status} in ('queued', 'placing', 'ringing', 'answered')`,
      ),
    index("call_records_finished_updated_idx")
      .on(table.updatedAt)
      .where(
        sql`${table.status} in ('completed', 'no_answer', 'busy', 'failed')`,
      ),
    index("call_records_covered_by_idx")
      .on(table.coveredBy)
      .where(sql`${table.coveredBy} is not null`),
  ],
);

export type CallRecordRow = typeof callRecords.$inferSelect;

/** What one library entry's install pins: per artifact, the file for each platform. */
export interface SpeechInstallPins {
  artifacts: Array<{
    id: string;
    /** Open: see `KNOWN_SPEECH_ARTIFACT_KINDS` in voice-backend-api. */
    kind: string;
    fileName?: string;
    sources: Record<string, { url: string; sha256: string; size: number }>;
    /** For the kind `gz`: the size the file unpacks to (an upper limit). */
    unpackedBytes?: number;
  }>;
}

/** What one server reports about one pack of an entry. */
export interface SpeechPackReport {
  state: "installing" | "ready" | "failed";
  reason?: string;
  progress?: number;
}

/** The saved connection of a remote entry (self-hosted server, cloud). No secret value: only the secret's NAME. */
export interface SpeechRemoteSettings {
  baseUrl: string;
  model: string;
  voice: string;
  apiKeySecretName: string | null;
}

/**
 * DESIRED STATE of the speech library: one row per installed (or configured)
 * entry, shared by every pod. Installing in the UI only writes this row; every
 * app pod reconciles its own data volume against it (state-and-scale: Postgres
 * is the source of truth, nothing is pod-local). `pins` freezes the exact
 * artifacts (URL, SHA-256, size per platform) at install time, so a newer
 * Checkstack never changes an installed engine behind the admin's back.
 */
export const speechInstalls = pgTable("speech_installs", {
  entryId: text("entry_id").primaryKey(),
  pins: jsonb("pins").$type<SpeechInstallPins>().notNull(),
  settings: jsonb("settings").$type<SpeechRemoteSettings>(),
  installedBy: text("installed_by").notNull(),
  installedAt: timestamp("installed_at").notNull().defaultNow(),
  /** Set when the entry has a non-permissive license: who accepted it and when. */
  licenseAcknowledgedBy: text("license_acknowledged_by"),
  licenseAcknowledgedAt: timestamp("license_acknowledged_at"),
});

/** What each pod reports about each entry: installing / ready / failed. Rows of pods that stopped reporting expire. */
export const speechPodInstalls = pgTable(
  "speech_pod_installs",
  {
    podId: text("pod_id").notNull(),
    entryId: text("entry_id").notNull(),
    podLabel: text("pod_label").notNull(),
    state: text("state").$type<"installing" | "ready" | "failed">().notNull(),
    reason: text("reason"),
    progress: real("progress"),
    /** Entries with packs: the state of each installed pack on this server, by pack id. */
    packs: jsonb("packs").$type<Record<string, SpeechPackReport>>(),
    cpuCores: integer("cpu_cores").notNull().default(0),
    arch: text("arch").notNull().default(""),
    updatedAt: timestamp("updated_at").notNull().defaultNow(),
  },
  (table) => [primaryKey({ columns: [table.podId, table.entryId] })],
);

/**
 * Compare-and-set lease so exactly one pod downloads an artifact upstream
 * (the others wait for it in the storage platform). Expires, so a crashed
 * holder never blocks forever.
 */
export const speechDownloadLeases = pgTable("speech_download_leases", {
  sha256: text("sha256").primaryKey(),
  holder: text("holder").notNull(),
  expiresAt: timestamp("expires_at").notNull(),
});

/**
 * Synthesized audio of one chunk of speech (a few words), by a key over
 * engine, voice and normalized text. The audio itself lives in the shared
 * storage namespace `voice-tts-clips`, addressed by `audio_sha256`; this table
 * is the index (and the list of what the namespace still references, so the
 * storage clean-up removes the rest). Every pod reads the same rows.
 */
export const ttsClips = pgTable(
  "tts_clips",
  {
    key: text("key").primaryKey(),
    audioSha256: text("audio_sha256").notNull(),
    format: text("format").notNull(),
    durationMs: integer("duration_ms").notNull(),
    engineId: text("engine_id").notNull(),
    voice: text("voice").notNull(),
    createdAt: timestamp("created_at").notNull().defaultNow(),
    lastUsedAt: timestamp("last_used_at").notNull().defaultNow(),
  },
  (table) => [
    index("tts_clips_sha_idx").on(table.audioSha256),
    index("tts_clips_used_idx").on(table.lastUsedAt),
  ],
);

/**
 * The clips a call flow's fixed texts need (prerendered when the flow is saved).
 * A pinned clip never expires; replacing the flow's texts, or deleting the flow,
 * releases its pins and the clips age out of the cache.
 */
export const ttsClipPins = pgTable(
  "tts_clip_pins",
  {
    owner: text("owner").notNull(),
    key: text("key").notNull(),
  },
  (table) => [
    primaryKey({ columns: [table.owner, table.key] }),
    index("tts_clip_pins_key_idx").on(table.key),
  ],
);

/**
 * Words of the administrator's own with how they are spoken: a respelling
 * (read as ordinary words) or IPA phonemes. Applied by every pod to every text
 * a call speaks; unique per word, ignoring case.
 */
export const voicePronunciations = pgTable(
  "voice_pronunciations",
  {
    id: text("id")
      .primaryKey()
      .$defaultFn(() => crypto.randomUUID()),
    word: text("word").notNull(),
    kind: text("kind").$type<"respelling" | "ipa">().notNull(),
    value: text("value").notNull(),
    createdAt: timestamp("created_at").notNull().defaultNow(),
    updatedAt: timestamp("updated_at").notNull().defaultNow(),
  },
  (table) => [
    uniqueIndex("voice_pronunciations_word_idx").on(sql`lower(${table.word})`),
  ],
);

/**
 * What the calls and connection checks say about each phone provider (see
 * `provider-health.ts`). One row per provider, shared by every pod.
 */
export const providerHealth = pgTable("provider_health", {
  providerId: text("provider_id").primaryKey(),
  stage: text("stage").$type<PhoneCheckStage>(),
  message: text("message"),
  failingSince: timestamp("failing_since", { withTimezone: true }),
  unknownDestinations: jsonb("unknown_destinations")
    .$type<string[]>()
    .notNull()
    .default([]),
  unknownAlerts: jsonb("unknown_alerts").$type<string[]>().notNull().default([]),
  failedAlerts: jsonb("failed_alerts").$type<string[]>().notNull().default([]),
  signInFailures: integer("sign_in_failures").notNull().default(0),
  nextProbeAt: timestamp("next_probe_at", { withTimezone: true }),
  lastSuccessAt: timestamp("last_success_at", { withTimezone: true }),
  resetAt: timestamp("reset_at", { withTimezone: true }),
  updatedAt: timestamp("updated_at", { withTimezone: true })
    .notNull()
    .defaultNow(),
});
