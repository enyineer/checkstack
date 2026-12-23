import type {
  ConnectionTestOutcome,
  RegistryDefinition,
} from "@checkstack/common";
import type { ProviderShift } from "./external-user-ref";

/**
 * What a schedule provider can do, declared (never inferred from which methods
 * happen to exist) so the platform and the UI decide from the flag:
 *
 * - `shifts`: it serves schedules (`listSchedules` + `listShifts`), so a
 *   Checkstack schedule can mirror one of its schedules.
 * - `alerts`: it can take over paging for a page (`createAlert` +
 *   `resolveAlert`), the alert hand-off.
 *
 * Registration rejects a provider whose flags and methods disagree.
 */
export type ScheduleProviderCapabilities = {
  readonly shifts: boolean;
  readonly alerts: boolean;
};

/**
 * `"builtin"` marks the schedule source the on-call plugin itself ships (the
 * Checkstack schedules); only that plugin may register one. Everything a
 * plugin contributes is `"external"` (the default).
 */
export type ScheduleProviderKind = "builtin" | "external";

/** One of a provider's own schedules. */
export interface ProviderSchedule {
  id: string;
  name: string;
  description?: string | null;
  /** IANA time zone the schedule is defined in, when the provider says. */
  timeZone?: string | null;
  /** Where to open the schedule in the provider's own UI. */
  url?: string | null;
}

/** A page of {@link ProviderSchedule}s; `nextCursor` null = the last page. */
export interface ProviderSchedulePage {
  schedules: ReadonlyArray<ProviderSchedule>;
  nextCursor: string | null;
}

/** A page of shifts; `nextCursor` null = the last page. */
export interface ProviderShiftPage {
  shifts: ReadonlyArray<ProviderShift>;
  nextCursor: string | null;
}

/** A link to somewhere the alert is useful (the page in Checkstack, a runbook). */
export interface AlertLink {
  label: string;
  url: string;
}

/** What the alert hand-off sends to the provider. */
export interface CreateAlertArgs<TConfig> {
  config: TConfig;
  /**
   * Where the alert goes in the provider (for GoAlert, the integration key of
   * a Generic API integration on the service). A credential: never log it.
   */
  externalServiceId: string;
  summary: string;
  /** The Checkstack page id: the provider's dedup key for this alert. */
  dedupKey: string;
  /** Flat facts about the page; values are plain strings. */
  details: Record<string, string>;
  /** The page's severity as Checkstack stores it (`null` when it has none). */
  severity: string | null;
  /** Provider-specific priority the attachment asks for, when it names one. */
  priority: string | null;
  /** Provider-specific escalation target (policy or team) the alert is routed to. */
  escalationTarget: string | null;
  /** The page in Checkstack and any other useful links. */
  links: ReadonlyArray<AlertLink>;
}

/**
 * A source of on-call schedules. The native (Checkstack) schedules are served
 * through the same shape as the external ones (GoAlert, PagerDuty), so
 * resolution never branches on where a schedule lives.
 *
 * Registered with `scheduleProviderExtensionPoint.register(provider)`. `id` is
 * the contributor's LOCAL id; the stored and served id is `<pluginId>.<id>`
 * (stored on every schedule that mirrors the provider).
 *
 * `config` is the shape of the connection the provider reads through: the host
 * resolves a schedule's connection (secrets included), parses it with
 * `config.schema` and hands the result to every method, so a provider never
 * sees a connection id and never reads a secret store.
 */
export interface ScheduleProvider<TConfig = unknown> extends RegistryDefinition<
  TConfig,
  ScheduleProviderCapabilities
> {
  /** Defaults to `"external"`; see {@link ScheduleProviderKind}. */
  kind?: ScheduleProviderKind;
  capabilities: ScheduleProviderCapabilities;
  /**
   * Check that `config` reaches the provider and signs in. A check that
   * completes and fails answers `ok: false`; a thrown error is also a failed
   * check. The result never contains a secret value.
   */
  testConnection(args: { config: TConfig }): Promise<ConnectionTestOutcome>;
  /** `capabilities.shifts`. The provider's schedules, one page at a time. */
  listSchedules?(args: {
    config: TConfig;
    cursor: string | null;
  }): Promise<ProviderSchedulePage>;
  /**
   * `capabilities.shifts`. Who is on call for the schedule in `[from, to)`,
   * one page at a time. Clip to the window and merge adjacent shifts of the
   * same person.
   */
  listShifts?(args: {
    config: TConfig;
    externalScheduleId: string;
    from: Date;
    to: Date;
    cursor: string | null;
  }): Promise<ProviderShiftPage>;
  /** `capabilities.alerts`. Hand a page off: the provider pages instead of Checkstack. */
  createAlert?(
    args: CreateAlertArgs<TConfig>,
  ): Promise<{ externalAlertId: string }>;
  /**
   * `capabilities.alerts`. Close an alert `createAlert` opened. Gets the same
   * `externalServiceId`, because a provider whose alert API is keyed by the
   * service (GoAlert's generic API) cannot resolve without it.
   */
  resolveAlert?(args: {
    config: TConfig;
    externalServiceId: string;
    externalAlertId: string;
  }): Promise<void>;
}
