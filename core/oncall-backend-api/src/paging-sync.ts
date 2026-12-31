import type {
  ConnectionTestOutcome,
  RegistryDefinition,
} from "@checkstack/common";

/**
 * What a paging-sync provider can do, declared:
 *
 * - `inbound`: the external system can acknowledge or resolve what was synced
 *   (`bindInbound` receives the host's callbacks).
 * - `services`: it can list the services (or projects, queues) a page can be
 *   synced to (`listServices`), for the target picker.
 *
 * Registration rejects a provider whose flags and methods disagree.
 */
export type PagingSyncCapabilities = {
  readonly inbound: boolean;
  readonly services: boolean;
};

/**
 * The page as the provider sees it, read when the event is delivered (so it is
 * current even when the delivery was retried). `status` is one of `"open"`,
 * `"acknowledged"`, `"resolved"`, `"expired"`; ignore values you do not know.
 */
export interface PageSyncPage {
  pageId: string;
  systemId: string;
  systemName: string | null;
  title: string;
  /** The severity as Checkstack stores it; `null` when the page has none. */
  severity: string | null;
  /** `"problem"`, `"manual"`, `"automation"`; ignore values you do not know. */
  source: string;
  status: string;
  problemId: string | null;
  incidentId: string | null;
  openedAt: Date;
  /** Zero based escalation level and the pass over the chain the page is at. */
  level: number;
  cycle: number;
  /** Absolute link to the page in Checkstack, when the instance knows its public URL. */
  url: string | null;
}

/** The person an acknowledgement is attributed to. */
export interface PageSyncActor {
  userId: string;
  name: string | null;
}

/**
 * What happened to the page. Providers MUST ignore event types they do not
 * know: new ones are added without a breaking change.
 */
export type PageSyncEvent =
  | { type: "opened"; at: Date }
  | { type: "escalated"; at: Date; level: number; cycle: number }
  | { type: "acknowledged"; at: Date; by: PageSyncActor | null; via: string }
  | { type: "resolved"; at: Date }
  | { type: "expired"; at: Date };

/** Where the page lives in the external system. */
export interface ExternalPageLink {
  /** The external system's id of the incident or alert. Unique per target. */
  externalId: string;
  /** Link to it in the external system's own UI. */
  url?: string | null;
}

/** One service (or project, queue) of the external system a page can sync to. */
export interface PagingSyncService {
  id: string;
  name: string;
  description?: string | null;
  url?: string | null;
}

/** A page of {@link PagingSyncService}s; `nextCursor` null = the last page. */
export interface PagingSyncServicePage {
  services: ReadonlyArray<PagingSyncService>;
  nextCursor: string | null;
}

/** An external person, as the external system names them. */
export interface PagingSyncActorRef {
  externalId?: string | null;
  email?: string | null;
  name?: string | null;
}

/**
 * How an inbound callback ended. All of them are normal answers (a webhook is
 * delivered at least once), never errors:
 *
 * - `applied`: the page moved.
 * - `already-applied`: the page was already acknowledged / resolved.
 * - `page-closed`: the page ended (resolved or expired) before the call.
 * - `unknown-link`: no page is linked to that external id.
 * - `unattributed`: an acknowledgement could not be attributed to anyone
 *   (the actor does not map to a user and nobody was notified).
 */
export type PagingSyncInboundStatus =
  | "applied"
  | "already-applied"
  | "page-closed"
  | "unknown-link"
  | "unattributed";

export interface PagingSyncInboundResult {
  status: PagingSyncInboundStatus;
}

/**
 * The host's callbacks for a provider, BOUND to that provider (it can only
 * touch pages synced through itself) and idempotent: delivering the same
 * webhook twice changes nothing the second time.
 */
export interface PagingSyncInbound {
  /** The external system acknowledged the incident. */
  acknowledge(args: {
    externalId: string;
    /** Who acknowledged; matched to a Checkstack user by manual mapping or verified email. */
    actor?: PagingSyncActorRef | null;
    at?: Date;
  }): Promise<PagingSyncInboundResult>;
  /** The external system resolved the incident. */
  resolve(args: {
    externalId: string;
    actor?: PagingSyncActorRef | null;
    at?: Date;
  }): Promise<PagingSyncInboundResult>;
  /**
   * The links of pages that are still open or acknowledged, for a provider
   * that polls instead of receiving webhooks.
   */
  openLinks(args: {
    limit: number;
  }): Promise<Array<{ externalId: string; connectionId: string | null }>>;
}

/**
 * A provider that mirrors on-call pages to an external incident system
 * (PagerDuty, Opsgenie, ...) and can take acknowledgements back.
 *
 * Registered with `pagingSyncProviderExtensionPoint.register(provider)`; the
 * stored id is `<pluginId>.<id>`. The host delivers every page lifecycle event
 * through a durable queue: `syncPage` is retried when it throws, and the
 * failure is recorded on the page's timeline. Because delivery is at least
 * once, `syncPage` MUST be idempotent: use `link` and `idempotencyKey`.
 *
 * `config` is the connection the target uses, resolved and parsed like a
 * schedule provider's.
 */
export interface PagingSyncProvider<
  TConfig = unknown,
> extends RegistryDefinition<TConfig, PagingSyncCapabilities> {
  capabilities: PagingSyncCapabilities;
  /** Check that `config` reaches the system and signs in (see `ConnectionTestOutcome`). */
  testConnection(args: { config: TConfig }): Promise<ConnectionTestOutcome>;
  /**
   * Mirror one lifecycle event. `link` is where the page already lives in the
   * external system (`null` before the first successful sync); return the link
   * the first time so later events find it. Return `null` when nothing is
   * tracked. Throw to have the delivery retried.
   */
  syncPage(args: {
    config: TConfig;
    page: PageSyncPage;
    event: PageSyncEvent;
    link: ExternalPageLink | null;
    /** The service the target is pointed at, when it names one. */
    externalServiceId: string | null;
    /** Stable per (page, target, event): safe to pass as the external system's dedup key. */
    idempotencyKey: string;
  }): Promise<ExternalPageLink | null>;
  /** `capabilities.services`. The services a target can point at, one page at a time. */
  listServices?(args: {
    config: TConfig;
    cursor: string | null;
  }): Promise<PagingSyncServicePage>;
  /**
   * `capabilities.inbound`. Called once, when the provider is registered, with
   * the callbacks bound to this provider. Keep them for your webhook route or
   * your polling job.
   */
  bindInbound?(args: { inbound: PagingSyncInbound }): void;
}
