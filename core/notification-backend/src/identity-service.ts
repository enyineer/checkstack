/**
 * Personal channel identities: the platform behind
 * `NotificationStrategy.personal`. A channel plugin declares its address and,
 * optionally, a sign-in and a directory; this service finds, proves, stores and
 * re-validates each person's address, and resolves the contact `send` gets.
 *
 * Nothing external is sent to an address before it is proven (sign-in, a code
 * the person typed back, or an admin-vouched mapping). Suggestions and pauses
 * are announced in-app only.
 */
import { personalAddressKey, type NotificationPersonalChannel, type NotificationStrategyRegistry, type PersonalDirectoryEntry, type PersonalLoginSpec, type RegisteredNotificationStrategy } from "@checkstack/notification-backend-api";
import { ORPCError } from "@orpc/server";
import {
  notFound,
  sanitizeOAuthReturnUrl,
  type VerificationService,
} from "@checkstack/backend-api";
import {
  extractErrorMessage,
  resolveText,
  type Logger,
  unknownName,
} from "@checkstack/common";
import type {
  ChannelIdentityAdmin,
  ConfirmIdentityCodeResult,
  IdentityDiscovery,
  IdentityDiscoveryUpdate,
  MyChannelIdentity,
  StartIdentityCodeResult,
} from "@checkstack/notification-common";
import {
  matchPeople,
  normalizeMatchValue,
  personMatchKey,
  implausibleListing,
  planLegacyGuess,
  reconcileIdentities,
  type DirectoryCandidate,
  type MatchablePerson,
  type PersonMatch,
} from "./identity-match";
import {
  buildAuthorizeUrl,
  buildClientMetadataDocument,
  createPkce,
  exchangeAndVerify,
  fetchDiscovery,
  randomToken,
  resolveLoginSpec,
  type ResolvedLoginSpec,
  SignInError,
  type JwksCache,
} from "./identity-login";
import {
  effectiveLoginStatus,
  type IdentitySettingsStore,
} from "./identity-settings";
import type { IdentityRow, IdentityStore } from "./identity-store";
import { linkingRefusal } from "./linking-user";
import { configOrDefaults, type StrategyService } from "./strategy-service";

/** Verification purpose of a personal address confirmation code. */
export const IDENTITY_PURPOSE = "notification.identity";
/** How long "Later" hides a suggestion. */
export const SNOOZE_MS = 7 * 24 * 60 * 60_000;
const SIGN_IN_TTL_MS = 10 * 60_000;
const DIRECTORY_PAGE_CAP = 1000;
const PEOPLE_PAGE_SIZE = 1000;

/** A person's account facts used for matching (from auth). */
export interface UserIdentityFacts {
  id: string;
  name: string;
  email: string;
  emailVerified: boolean;
  emailIsPlaceholder: boolean;
  accountId?: string;
}

/** The auth calls the service needs (the AuthApi RPC client satisfies it). */
export interface IdentityAuthPort {
  listUserIdentityFacts(input: {
    providerId?: string;
    userIds?: string[];
    afterId?: string;
    limit?: number;
  }): Promise<{ users: UserIdentityFacts[]; nextAfterId?: string }>;
}

export interface IdentityServiceDeps {
  store: IdentityStore;
  settings: IdentitySettingsStore;
  strategyRegistry: NotificationStrategyRegistry;
  strategyService: StrategyService;
  verification: VerificationService;
  auth: IdentityAuthPort;
  /** Insert one in-app notification for a user (no external delivery). */
  notifyInApp: (args: {
    userId: string;
    title: string;
    body: string;
    actionUrl: string;
    collapseKey: string;
  }) => Promise<void>;
  jwksCache: JwksCache;
  logger: Logger;
  /** The redirect URI registered with the outside system. */
  callbackUrl: string;
  /** Path of the "Your channels" settings section (in-app links, sign-in return). */
  channelsPath: string;
  /** Path of the admin "Delivery channels" section (Test sign-in return). */
  adminChannelsPath: string;
  /** Absolute URL of the CIMD document Checkstack serves for a channel. */
  clientMetadataUrl: (strategyId: string) => string;
  /** Guarded `fetch` for outbound calls to the outside system. */
  createFetch: () => typeof fetch;
  now?: () => Date;
}

type PersonalStrategy = RegisteredNotificationStrategy & {
  personal: NotificationPersonalChannel<unknown, unknown>;
};

export class IdentityInputError extends ORPCError<"BAD_REQUEST", undefined> {
  constructor(message: string) {
    super("BAD_REQUEST", { message });
  }
}

function isPersonal(strategy: RegisteredNotificationStrategy): strategy is PersonalStrategy {
  return strategy.personal !== undefined;
}

/**
 * PURE: an identity the person proved THEMSELVES (sign-in or a code they typed
 * back) and that is still active. Vouched, imported and guessed identities are
 * delivered to, but never trusted to approve an account link.
 */
export function isProvenByPerson(
  row: Pick<IdentityRow, "status" | "source">,
): boolean {
  return row.status === "active" && (row.source === "login" || row.source === "code");
}

/**
 * How long an address may be missing from the directory and still resume on its
 * own. After that the name may belong to somebody else.
 */
const RESUME_WITHIN_MS = 7 * 24 * 60 * 60_000;

/** The plain-words reason shown for a paused identity. */
export function pauseReasonText({
  reason,
  address,
  channel,
}: {
  reason: string | null;
  address: string;
  channel: string;
}): string {
  if (reason === "changed") {
    return `Your details in ${channel} no longer point to ${address}. Confirm your address again to resume.`;
  }
  if (reason === "reconfirm") {
    return `${address} has to be confirmed again for ${channel}. Confirm your address again to resume.`;
  }
  return `${address} no longer exists in ${channel}. Connect your account again to resume.`;
}

const labelOf = (strategy: RegisteredNotificationStrategy): string =>
  resolveText(strategy.label);

const describeAddress = ({
  strategy,
  address,
}: {
  strategy: PersonalStrategy;
  address: unknown;
}): string => {
  try {
    return strategy.personal.describe({ address });
  } catch {
    return "(unreadable address)";
  }
};

const rawLoginSpecOf = ({
  strategy,
  config,
}: {
  strategy: PersonalStrategy;
  config: unknown;
}): PersonalLoginSpec<unknown> | undefined => {
  if (config === undefined || !strategy.personal.login) return undefined;
  try {
    return strategy.personal.login({ config });
  } catch {
    return undefined;
  }
};

const toCandidates = ({
  strategy,
  entries,
  field,
}: {
  strategy: PersonalStrategy;
  entries: PersonalDirectoryEntry<unknown>[];
  field: string;
}): DirectoryCandidate<unknown>[] =>
  entries.flatMap((entry) => {
    try {
      const address = strategy.personal.address.parse(entry.address);
      return [
        {
          address,
          addressKey: personalAddressKey({ personal: strategy.personal, address }),
          ...(entry.displayName ? { displayName: entry.displayName } : {}),
          ...(normalizeMatchValue(entry.values[field])
            ? { value: normalizeMatchValue(entry.values[field]) }
            : {}),
        },
      ];
    } catch {
      return [];
    }
  });

const validateDiscovery = ({
  strategy,
  discovery,
}: {
  strategy: PersonalStrategy;
  discovery: IdentityDiscovery;
}): IdentityDiscovery => {
  const directory = strategy.personal.directory;
  if (discovery.mode === "off") return { mode: "off", vouch: false };
  if (!directory) {
    throw new IdentityInputError(`${labelOf(strategy)} has no directory to find people in.`);
  }
  const field = discovery.directoryField ?? directory.emailField;
  const known = field in directory.fields;
  const custom =
    directory.customField !== undefined &&
    field.startsWith(directory.customField.prefix) &&
    field.length > directory.customField.prefix.length;
  if (!known && !custom) {
    throw new IdentityInputError(
      `Unknown directory field "${field}". Pick one of ${Object.keys(directory.fields).join(", ")}${directory.customField ? ` or ${directory.customField.prefix}<name>` : ""}.`,
    );
  }
  if (discovery.mode === "account" && !discovery.providerId) {
    throw new IdentityInputError("Pick the sign-in provider whose account id is matched (for example ldap).");
  }
  if (discovery.vouch && discovery.mode !== "account") {
    throw new IdentityInputError(
      "Only a mapping on a sign-in account id can be vouched for; email matches are always confirmed with a code.",
    );
  }
  return {
    mode: discovery.mode,
    directoryField: field,
    ...(discovery.mode === "account" ? { providerId: discovery.providerId } : {}),
    vouch: discovery.vouch,
  };
};

export function createIdentityService(deps: IdentityServiceDeps) {
  const {
    store,
    settings,
    strategyRegistry,
    strategyService,
    verification,
    auth,
    notifyInApp,
    jwksCache,
    logger,
    callbackUrl,
    channelsPath,
    adminChannelsPath,
    clientMetadataUrl,
    createFetch,
  } = deps;
  const clock = deps.now ?? (() => new Date());

  const personalStrategies = (): PersonalStrategy[] =>
    strategyRegistry.getStrategies().filter((s) => isPersonal(s));

  const requirePersonal = (strategyId: string): PersonalStrategy => {
    const strategy = strategyRegistry.getStrategy({ qualifiedId: strategyId });
    if (!strategy || !isPersonal(strategy)) {
      throw notFound({ what: "Personal channel", id: strategyId });
    }
    return strategy;
  };

  const configOf = async (strategy: PersonalStrategy): Promise<unknown> =>
    strategyService.getStrategyConfig({ strategy });

  const loginSpecOf = (
    strategy: PersonalStrategy,
    config: unknown,
  ): ResolvedLoginSpec | undefined => {
    const spec = rawLoginSpecOf({ strategy, config });
    return spec
      ? resolveLoginSpec({ spec, metadataDocumentUrl: clientMetadataUrl(strategy.qualifiedId) })
      : undefined;
  };

  /**
   * The CIMD document of a channel whose sign-in uses one, else `undefined`
   * (the handler answers 404, so nothing is served for static clients).
   */
  const getClientMetadataDocument = async ({
    strategyId,
  }: {
    strategyId: string;
  }): Promise<Record<string, unknown> | undefined> => {
    const strategy = strategyRegistry.getStrategy({ qualifiedId: strategyId });
    if (!strategy || !isPersonal(strategy)) return undefined;
    const spec = rawLoginSpecOf({ strategy, config: await configOf(strategy) });
    if (spec?.client.type !== "metadata-document") return undefined;
    return buildClientMetadataDocument({
      clientId: clientMetadataUrl(strategyId),
      redirectUri: callbackUrl,
      scopes: spec.scopes ?? ["openid"],
    });
  };

  // ── Upgrade import, phase 1 (no outside calls) ─────────────────────────

  /**
   * Turn addresses people SAVED in the old per-user settings into active
   * identities (they typed them, and they worked). Idempotent; runs once per
   * channel, guarded by `legacyImportedAt`.
   */
  const ensureLegacyImported = async (strategy: PersonalStrategy): Promise<number> => {
    const current = await settings.get(strategy.qualifiedId);
    if (current.legacyImportedAt) return 0;
    const fromUserConfig = strategy.personal.legacy?.fromUserConfig;
    let imported = 0;
    if (fromUserConfig) {
      const config = await configOf(strategy);
      const prefs = await strategyService.listUserPreferencesForStrategy(
        strategy.qualifiedId,
      );
      for (const { userId, preference } of prefs) {
        if (!preference.userConfig || config === undefined) continue;
        let address: unknown;
        try {
          address = fromUserConfig({ userConfig: preference.userConfig, config });
          address = address === undefined ? undefined : strategy.personal.address.parse(address);
        } catch {
          address = undefined;
        }
        if (address === undefined) continue;
        const addressKey = personalAddressKey({ personal: strategy.personal, address });
        // Two people saved the same address: the second confirms it first.
        const holders = await store.activeHolders({
          strategyId: strategy.qualifiedId,
          addressKey,
          exceptUserId: userId,
        });
        const shared = holders.length > 0;
        const inserted = await store.insertIfAbsent({
          row: {
            userId,
            strategyQualifiedId: strategy.qualifiedId,
            status: shared ? "paused" : "active",
            address,
            addressKey,
            source: "legacy",
            matchedBy: null,
            displayName: null,
            reason: shared ? "reconfirm" : null,
            vouched: false,
            snoozedUntil: null,
            promptedAt: null,
            verifiedAt: null,
          },
          now: clock(),
        });
        if (inserted) imported += 1;
      }
    }
    await settings.update(strategy.qualifiedId, (s) => ({
      ...s,
      legacyImportedAt: clock().toISOString(),
    }));
    if (imported > 0) {
      logger.info(
        `[identity] Kept ${imported} saved ${labelOf(strategy)} address(es) as connected identities`,
      );
    }
    return imported;
  };

  // ── Contacts (delivery) ───────────────────────────────────────────────

  /**
   * The contact each user is reached at on a personal channel: their ACTIVE
   * identity only. Until the upgrade import ran, an address saved in the old
   * settings still counts (never the old guess).
   */
  const contactsFor = async ({
    strategy,
    userIds,
  }: {
    strategy: RegisteredNotificationStrategy;
    userIds: string[];
  }): Promise<Map<string, string>> => {
    const contacts = new Map<string, string>();
    if (!isPersonal(strategy) || userIds.length === 0) return contacts;
    const rows = await store.listActive({ strategyId: strategy.qualifiedId, userIds });
    for (const row of rows) {
      try {
        contacts.set(row.userId, strategy.personal.contact({ address: row.address }));
      } catch (error) {
        logger.warn(
          `[identity] Unreadable ${strategy.qualifiedId} address of user ${row.userId}: ${extractErrorMessage(error)}`,
        );
      }
    }
    const fromUserConfig = strategy.personal.legacy?.fromUserConfig;
    if (fromUserConfig && contacts.size < userIds.length) {
      const current = await settings.get(strategy.qualifiedId);
      if (!current.legacyImportedAt) {
        const config = await configOf(strategy);
        for (const userId of userIds) {
          if (contacts.has(userId) || config === undefined) continue;
          try {
            const pref = await strategyService.getUserPreference(userId, strategy.qualifiedId);
            if (!pref?.userConfig) continue;
            const address = fromUserConfig({ userConfig: pref.userConfig, config });
            if (address !== undefined) {
              contacts.set(userId, strategy.personal.contact({ address }));
            }
          } catch {
            // Unreadable or not an address: only this person is not reached here.
          }
        }
      }
    }
    return contacts;
  };

  /**
   * The personal addresses one user PROVED themselves (signed in, or typed a
   * code sent there), per channel. Account linking sends its code only to
   * these: an admin-vouched mapping or an address imported from an older
   * release was never proven by the person, so it does not count.
   */
  const provenContactsOf = async ({
    userId,
  }: {
    userId: string;
  }): Promise<Array<{ strategyQualifiedId: string; contact: string }>> => {
    const proven: Array<{ strategyQualifiedId: string; contact: string }> = [];
    const rows = await store.listForUser({ userId });
    for (const row of rows) {
      if (!isProvenByPerson(row)) continue;
      const strategy = strategyRegistry.getStrategy({ qualifiedId: row.strategyQualifiedId });
      if (!strategy || !isPersonal(strategy)) continue;
      try {
        proven.push({
          strategyQualifiedId: row.strategyQualifiedId,
          contact: strategy.personal.contact({ address: row.address }),
        });
      } catch {
        // Unreadable address: not a channel the code can go to.
      }
    }
    return proven;
  };

  // ── The signed-in person's view ───────────────────────────────────────

  const factsOf = async (userId: string): Promise<UserIdentityFacts | undefined> => {
    const { users } = await auth.listUserIdentityFacts({ userIds: [userId], limit: 1 });
    return users[0];
  };

  const getMine = async ({ userId }: { userId: string }): Promise<MyChannelIdentity[]> => {
    const facts = await factsOf(userId);
    const own = await store.listForUser({ userId });
    const rows = new Map(own.map((row) => [row.strategyQualifiedId, row]));
    const result: MyChannelIdentity[] = [];
    const strategies = personalStrategies();
    const stored = await strategyService.getStrategySettings({ strategies });
    for (const strategy of strategies) {
      const saved = stored.get(strategy.qualifiedId);
      // A channel whose settings cannot be read must not hide the others.
      if (!saved?.meta.enabled || saved.unreadable) continue;
      const config = configOrDefaults({ schema: strategy.config, stored: saved.config });
      const current = await settings.get(strategy.qualifiedId);
      const spec = loginSpecOf(strategy, config);
      const row = rows.get(strategy.qualifiedId);
      const base = {
        strategyId: strategy.qualifiedId,
        displayName: labelOf(strategy),
        icon: strategy.icon,
        canSignIn:
          effectiveLoginStatus({ settings: current, spec }) === "available",
        inputHint: strategy.personal.inputHint,
        emailVerified: facts?.emailVerified ?? false,
        emailIsPlaceholder: facts?.emailIsPlaceholder ?? false,
      };
      if (!row || row.status === "declined") {
        result.push({ ...base, status: "none" });
        continue;
      }
      const address = describeAddress({ strategy, address: row.address });
      if (row.status === "suggested") {
        result.push({
          ...base,
          status: "suggested",
          suggestion: {
            address,
            ...(row.displayName ? { displayName: row.displayName } : {}),
            vouched: row.vouched,
          },
          ...(row.snoozedUntil && row.snoozedUntil > clock()
            ? { snoozedUntil: row.snoozedUntil }
            : {}),
        });
        continue;
      }
      result.push({
        ...base,
        status: row.status,
        address,
        source: row.source === "discovery" ? "code" : row.source,
        ...(row.verifiedAt ? { verifiedAt: row.verifiedAt } : {}),
        ...(row.status === "paused"
          ? {
              reason: pauseReasonText({
                reason: row.reason,
                address,
                channel: labelOf(strategy),
              }),
            }
          : {}),
      });
    }
    return result;
  };

  // ── Confirmation codes ────────────────────────────────────────────────

  const startCode = async ({
    userId,
    requester,
    strategyId,
    input,
  }: {
    userId: string;
    requester: { name: string; email?: string };
    strategyId: string;
    input?: string;
  }): Promise<StartIdentityCodeResult> => {
    const strategy = requirePersonal(strategyId);
    const label = labelOf(strategy);
    const meta = await strategyService.getStrategyMeta(strategyId);
    const config = await configOf(strategy);
    if (!meta.enabled || config === undefined) {
      return { status: "send-failed", message: `${label} is not set up by your administrator.` };
    }
    const row = await store.get({ userId, strategyId });
    let address: unknown;
    let origin: "manual" | "suggestion" = "manual";
    if (input === undefined) {
      if (row?.status !== "suggested") {
        return { status: "invalid-input", message: "There is no suggestion to confirm. Type your address instead." };
      }
      address = row.address;
      origin = "suggestion";
    } else {
      address = strategy.personal.parseInput({ input: input.trim(), config });
      if (address === undefined) {
        return {
          status: "invalid-input",
          message: strategy.personal.inputHint
            ? `That is not a ${label} address. It looks like ${strategy.personal.inputHint}.`
            : `That is not a ${label} address.`,
        };
      }
    }
    const parsed = strategy.personal.address.safeParse(address);
    if (!parsed.success) {
      return { status: "invalid-input", message: `That is not a ${label} address.` };
    }
    address = parsed.data;
    const addressKey = personalAddressKey({ personal: strategy.personal, address });
    const shown = describeAddress({ strategy, address: address });
    const holders = await store.activeHolders({ strategyId, addressKey, exceptUserId: userId });
    if (holders.length > 0) {
      return {
        status: "taken",
        message: `${shown} is already connected to another Checkstack account. Ask an administrator if it is yours.`,
      };
    }
    const directory = strategy.personal.directory;
    let displayName: string | undefined;
    if (directory) {
      let entry: PersonalDirectoryEntry<unknown> | undefined;
      try {
        entry = await directory.lookup({ config, address, fields: [directory.emailField], logger });
      } catch (error) {
        return {
          status: "send-failed",
          message: `${label} could not be reached: ${extractErrorMessage(error)}`,
        };
      }
      if (!entry) {
        return { status: "not-found", message: `${shown} does not exist in ${label}.` };
      }
      displayName = entry.displayName;
    }

    const issued = await verification.issue({
      userId,
      purpose: IDENTITY_PURPOSE,
      subject: `${strategyId}:${addressKey}`,
      requester: { name: requester.name, ...(requester.email ? { email: requester.email } : {}) },
      action: `send Checkstack alerts to this ${label} account`,
      context: {
        strategyId,
        address: JSON.stringify(address),
        origin,
        ...(origin === "suggestion" && row?.matchedBy ? { matchedBy: row.matchedBy } : {}),
        ...(displayName ? { displayName: displayName.slice(0, 200) } : {}),
      },
    });
    if (!issued.ok) {
      return { status: "rate-limited", retryAfterMs: issued.retryAfterMs };
    }
    try {
      const result = await strategy.send({
        user: { userId, email: requester.email, displayName: requester.name },
        contact: strategy.personal.contact({ address }),
        notification: {
          title: "Your Checkstack verification code",
          body: resolveText(issued.message),
          importance: "info",
          type: "verification",
          source: "Checkstack",
          timestamp: clock().toISOString(),
        },
        strategyConfig: config,
        userConfig: undefined,
        layoutConfig: undefined,
        logger,
      });
      if (!result.ok) {
        return {
          status: "send-failed",
          message: `${label} did not accept the code: ${result.error ?? "unknown error"}`,
        };
      }
    } catch (error) {
      return { status: "send-failed", message: `${label} could not be reached: ${extractErrorMessage(error)}` };
    }
    return {
      status: "sent",
      challengeId: issued.challengeId,
      sentTo: shown,
      expiresAt: issued.expiresAt,
    };
  };

  const confirmCode = async ({
    userId,
    strategyId,
    challengeId,
    code,
  }: {
    userId: string;
    strategyId: string;
    challengeId: string;
    code: string;
  }): Promise<ConfirmIdentityCodeResult> => {
    const strategy = requirePersonal(strategyId);
    const result = await verification.confirm({
      userId,
      purpose: IDENTITY_PURPOSE,
      challengeId,
      code,
    });
    if (!result.ok) {
      if (result.reason === "wrong") {
        return { status: "wrong-code", attemptsLeft: result.attemptsLeft };
      }
      return { status: result.reason === "not-yours" ? "other-user" : result.reason };
    }
    if (result.context.strategyId !== strategyId || !result.context.address) {
      return { status: "not-found" };
    }
    let address: unknown;
    try {
      address = strategy.personal.address.parse(JSON.parse(result.context.address));
    } catch {
      return { status: "not-found" };
    }
    const addressKey = personalAddressKey({ personal: strategy.personal, address });
    const holders = await store.activeHolders({ strategyId, addressKey, exceptUserId: userId });
    if (holders.length > 0) return { status: "taken" };
    const now = clock();
    const written = await store.upsert({
      row: {
        userId,
        strategyQualifiedId: strategyId,
        status: "active",
        address,
        addressKey,
        source: "code",
        matchedBy: result.context.origin === "suggestion" ? (result.context.matchedBy ?? null) : null,
        displayName: result.context.displayName ?? null,
        reason: null,
        vouched: false,
        snoozedUntil: null,
        promptedAt: null,
        verifiedAt: now,
        checkedAt: now,
      },
      now,
    });
    if (!written) return { status: "taken" };
    return { status: "connected", address: describeAddress({ strategy, address: address }) };
  };

  const respond = async ({
    userId,
    strategyId,
    response,
  }: {
    userId: string;
    strategyId: string;
    response: "turn-on" | "not-me" | "later";
  }): Promise<{ status: "connected" | "dismissed" | "snoozed" | "needs-code" | "no-suggestion" }> => {
    requirePersonal(strategyId);
    const row = await store.get({ userId, strategyId });
    if (row?.status !== "suggested") return { status: "no-suggestion" };
    const now = clock();
    if (response === "not-me") {
      await store.patch({ userId, strategyId, set: { status: "declined", snoozedUntil: null }, now });
      return { status: "dismissed" };
    }
    if (response === "later") {
      await store.patch({
        userId,
        strategyId,
        set: { snoozedUntil: new Date(now.getTime() + SNOOZE_MS) },
        now,
      });
      return { status: "snoozed" };
    }
    if (!row.vouched) return { status: "needs-code" };
    const holders = await store.activeHolders({
      strategyId,
      addressKey: row.addressKey,
      exceptUserId: userId,
    });
    if (holders.length > 0) return { status: "no-suggestion" };
    const written = await store.patch({
      userId,
      strategyId,
      set: {
        status: "active",
        source: "vouched",
        verifiedAt: now,
        checkedAt: now,
        snoozedUntil: null,
        reason: null,
      },
      now,
    });
    return { status: written ? "connected" : "no-suggestion" };
  };

  const disconnect = async ({ userId, strategyId }: { userId: string; strategyId: string }) => {
    const strategy = requirePersonal(strategyId);
    // Import first, so a saved old-style address cannot come back after this.
    await ensureLegacyImported(strategy);
    await store.remove({ userId, strategyId });
  };

  // ── Sign-in ───────────────────────────────────────────────────────────

  const startSignIn = async ({
    userId,
    strategyId,
    mode,
    returnUrl,
  }: {
    userId: string;
    strategyId: string;
    mode: "connect" | "test";
    returnUrl?: string;
  }): Promise<{ authUrl: string }> => {
    const strategy = requirePersonal(strategyId);
    const config = await configOf(strategy);
    const spec = loginSpecOf(strategy, config);
    const label = labelOf(strategy);
    if (!spec) {
      throw new IdentityInputError(
        `Sign in with ${label} is not set up: add the sign-in client settings to the channel first.`,
      );
    }
    if (mode === "connect") {
      const current = await settings.get(strategyId);
      if (effectiveLoginStatus({ settings: current, spec }) !== "available") {
        throw new IdentityInputError(
          `Sign in with ${label} is not available yet. Confirm your address with a code instead.`,
        );
      }
    }
    const { discovery, error } = await fetchDiscovery({
      discoveryUrl: spec.discoveryUrl,
      fetchFn: createFetch(),
    });
    if (!discovery) {
      if (mode === "test") {
        await recordTest({ strategyId, spec, ok: false, reason: `Discovery failed: ${error ?? "unknown"}` });
      }
      throw new IdentityInputError(`${label} could not be reached: ${error ?? "unknown error"}`);
    }
    const pkce = createPkce();
    const nonce = randomToken();
    const id = randomToken();
    const fallback = mode === "test" ? adminChannelsPath : channelsPath;
    await store.createSignIn({
      signIn: {
        id,
        userId,
        strategyQualifiedId: strategyId,
        mode,
        codeVerifier: pkce.verifier,
        nonce,
        returnUrl: sanitizeOAuthReturnUrl({ returnUrl, fallback }),
        expiresAt: new Date(clock().getTime() + SIGN_IN_TTL_MS),
      },
    });
    return {
      authUrl: buildAuthorizeUrl({
        discovery,
        clientId: spec.clientId,
        redirectUri: callbackUrl,
        scopes: spec.scopes ?? ["openid"],
        state: id,
        nonce,
        codeChallenge: pkce.challenge,
      }),
    };
  };

  const recordTest = async ({
    strategyId,
    spec,
    ok,
    reason,
  }: {
    strategyId: string;
    spec: ResolvedLoginSpec;
    ok: boolean;
    reason?: string;
  }) => {
    await settings.update(strategyId, (s) => ({
      ...s,
      login: {
        ...s.login,
        status: ok ? "available" : "unavailable",
        ...(reason ? { reason: reason.slice(0, 1000) } : { reason: undefined }),
        checkedAt: clock().toISOString(),
        testedClientId: spec.clientId,
        testedDiscoveryUrl: spec.discoveryUrl,
      },
    }));
  };

  /**
   * Finish a sign-in from the callback. Returns the path (with query) to
   * redirect the browser to.
   */
  const completeSignIn = async ({
    state,
    code,
    error,
    errorDescription,
    sessionUserId,
  }: {
    state: string | null;
    code: string | null;
    error: string | null;
    errorDescription: string | null;
    sessionUserId: string | undefined;
  }): Promise<string> => {
    const withQuery = (path: string, params: Record<string, string>) => {
      const hashAt = path.indexOf("#");
      const base = hashAt === -1 ? path : path.slice(0, hashAt);
      const hash = hashAt === -1 ? "" : path.slice(hashAt);
      return `${base}${base.includes("?") ? "&" : "?"}${new URLSearchParams(params).toString()}${hash}`;
    };
    const signIn = state ? await store.consumeSignIn({ id: state, now: clock() }) : undefined;
    if (!signIn) {
      return withQuery(channelsPath, {
        identityError: "This sign-in expired or was already used. Start it again.",
      });
    }
    const back = (params: Record<string, string>) => withQuery(signIn.returnUrl, params);
    const refusal = linkingRefusal({ sessionUserId, startedBy: signIn.userId });
    if (refusal) {
      logger.warn(`[identity] Sign-in callback rejected: ${refusal.reason}`);
      return back({ identityError: refusal.message });
    }
    const strategy = strategyRegistry.getStrategy({ qualifiedId: signIn.strategyQualifiedId });
    if (!strategy || !isPersonal(strategy)) {
      return back({ identityError: "This channel no longer exists." });
    }
    const label = labelOf(strategy);
    const config = await configOf(strategy);
    const spec = loginSpecOf(strategy, config);
    if (!spec) return back({ identityError: `Sign in with ${label} is no longer set up.` });

    const fail = async (reason: string) => {
      if (signIn.mode === "test") {
        await recordTest({ strategyId: strategy.qualifiedId, spec, ok: false, reason });
        return back({ identityTest: "failed", identityError: reason });
      }
      return back({ identityError: reason });
    };
    if (error) {
      return fail(`${label} refused the sign-in: ${errorDescription ?? error}`);
    }
    if (!code) return fail(`${label} returned no authorization code.`);

    let claims: Record<string, unknown>;
    try {
      const fetchFn = createFetch();
      const { discovery, error: discoveryError } = await fetchDiscovery({
        discoveryUrl: spec.discoveryUrl,
        fetchFn,
      });
      if (!discovery) return await fail(`Discovery failed: ${discoveryError ?? "unknown"}`);
      claims = await exchangeAndVerify({
        discovery,
        spec,
        code,
        codeVerifier: signIn.codeVerifier,
        redirectUri: callbackUrl,
        nonce: signIn.nonce,
        fetchFn,
        cache: jwksCache,
        now: clock(),
      });
    } catch (error_) {
      const reason = error_ instanceof SignInError ? error_.message : extractErrorMessage(error_);
      logger.warn(`[identity] ${label} sign-in failed: ${reason}`);
      return fail(reason);
    }

    let address: unknown;
    try {
      address = spec.toAddress({ claims });
      address = address === undefined ? undefined : strategy.personal.address.parse(address);
    } catch {
      address = undefined;
    }
    if (address === undefined) {
      return fail(`${label} did not say who signed in.`);
    }
    const shown = describeAddress({ strategy, address: address });
    if (signIn.mode === "test") {
      await recordTest({ strategyId: strategy.qualifiedId, spec, ok: true });
      return back({ identityTest: "passed", identityAddress: shown });
    }
    const addressKey = personalAddressKey({ personal: strategy.personal, address });
    const taken = () =>
      back({
        identityError: `${shown} is already connected to another Checkstack account. Ask an administrator if it is yours.`,
      });
    const holders = await store.activeHolders({
      strategyId: strategy.qualifiedId,
      addressKey,
      exceptUserId: signIn.userId,
    });
    if (holders.length > 0) return taken();
    const now = clock();
    const written = await store.upsert({
      row: {
        userId: signIn.userId,
        strategyQualifiedId: strategy.qualifiedId,
        status: "active",
        address,
        addressKey,
        source: "login",
        matchedBy: null,
        displayName: null,
        reason: null,
        vouched: false,
        snoozedUntil: null,
        promptedAt: null,
        verifiedAt: now,
        checkedAt: now,
      },
      now,
    });
    if (!written) return taken();
    return back({ identityConnected: strategy.qualifiedId, identityAddress: shown });
  };

  // ── Admin ─────────────────────────────────────────────────────────────

  const getAdmin = async ({ strategyId }: { strategyId: string }): Promise<ChannelIdentityAdmin> => {
    const strategy = requirePersonal(strategyId);
    const config = await configOf(strategy);
    const current = await settings.get(strategyId);
    const spec = loginSpecOf(strategy, config);
    const counts = await store.countByStatus({ strategyId });
    const directory = strategy.personal.directory;
    const lastSync = current.lastSync;
    const conflictUserIds = [
      ...new Set((lastSync?.conflicts ?? []).flatMap((c) => c.userIds)),
    ];
    const names = new Map<string, string>();
    if (conflictUserIds.length > 0) {
      const { users } = await auth.listUserIdentityFacts({
        userIds: conflictUserIds,
        limit: conflictUserIds.length,
      });
      for (const user of users) names.set(user.id, user.name || user.email);
    }
    return {
      strategyId,
      displayName: labelOf(strategy),
      discovery: current.discovery,
      directoryFields: directory
        ? Object.entries(directory.fields).map(([path, label]) => ({ path, label }))
        : [],
      ...(directory ? { emailField: directory.emailField } : {}),
      ...(directory?.customField ? { customField: directory.customField } : {}),
      hasDirectory: directory !== undefined,
      hasLogin: strategy.personal.login !== undefined,
      login: {
        status: effectiveLoginStatus({ settings: current, spec }),
        ...(current.login.reason && current.login.status === "unavailable"
          ? { reason: current.login.reason }
          : {}),
        ...(current.login.checkedAt ? { checkedAt: new Date(current.login.checkedAt) } : {}),
        probe: current.login.probe,
        redirectUri: callbackUrl,
      },
      coverage: {
        active: counts.active,
        suggested: counts.suggested,
        paused: counts.paused,
        notFound: lastSync?.notFound ?? 0,
        conflicts: (lastSync?.conflicts ?? []).map((conflict) => ({
          address: conflict.address,
          users: conflict.userIds.map((id) => ({ id, name: names.get(id) ?? unknownName({ thing: "user" }) })),
        })),
        ...(lastSync
          ? {
              lastSync: {
                at: new Date(lastSync.at),
                ok: lastSync.ok,
                ...(lastSync.error ? { error: lastSync.error } : {}),
              },
            }
          : {}),
      },
    };
  };

  /** Validate an admin's discovery settings against the channel's directory. */

  const updateSettings = async ({
    strategyId,
    discovery,
  }: {
    strategyId: string;
    discovery: IdentityDiscoveryUpdate;
  }): Promise<void> => {
    const strategy = requirePersonal(strategyId);
    let next = validateDiscovery({
      strategy,
      discovery: { ...discovery, vouch: discovery.vouch ?? false },
    });
    if (discovery.vouch === undefined) {
      const { discovery: stored } = await settings.get(strategyId);
      const sameRule =
        stored.mode === next.mode &&
        stored.providerId === next.providerId &&
        stored.directoryField === next.directoryField;
      next = { ...next, vouch: sameRule && stored.vouch };
    }
    await settings.update(strategyId, (s) => ({ ...s, discovery: next }));
    if (next.mode === "off") {
      const removed = await store.removeSuggestions({ strategyId });
      if (removed > 0) logger.info(`[identity] Discovery off: removed ${removed} suggestion(s)`);
    }
  };

  /** Probe the sign-in discovery document after the channel config was saved. */
  const probeAfterSave = async ({ strategyId }: { strategyId: string }): Promise<void> => {
    const strategy = strategyRegistry.getStrategy({ qualifiedId: strategyId });
    if (!strategy || !isPersonal(strategy)) return;
    const spec = loginSpecOf(strategy, await configOf(strategy));
    if (!spec) return;
    const { probe } = await fetchDiscovery({
      discoveryUrl: spec.discoveryUrl,
      fetchFn: createFetch(),
    });
    await settings.update(strategyId, (s) => ({ ...s, login: { ...s.login, probe } }));
  };

  // ── Directory sync ────────────────────────────────────────────────────

  const listDirectory = async ({
    strategy,
    config,
    fields,
  }: {
    strategy: PersonalStrategy;
    config: unknown;
    fields: string[];
  }): Promise<PersonalDirectoryEntry<unknown>[]> => {
    const directory = strategy.personal.directory;
    if (!directory) return [];
    const entries: PersonalDirectoryEntry<unknown>[] = [];
    let cursor: string | undefined;
    for (let page = 0; page < DIRECTORY_PAGE_CAP; page += 1) {
      const result = await directory.list({ config, cursor, fields, logger });
      entries.push(...result.entries);
      if (!result.nextCursor || result.nextCursor === cursor) return entries;
      cursor = result.nextCursor;
    }
    throw new Error(`The directory has more than ${DIRECTORY_PAGE_CAP} pages; stopped`);
  };

  const listPeople = async ({ providerId }: { providerId?: string }): Promise<UserIdentityFacts[]> => {
    const people: UserIdentityFacts[] = [];
    let afterId: string | undefined;
    for (;;) {
      const page = await auth.listUserIdentityFacts({
        ...(providerId ? { providerId } : {}),
        ...(afterId ? { afterId } : {}),
        limit: PEOPLE_PAGE_SIZE,
      });
      people.push(...page.users);
      if (!page.nextAfterId) return people;
      afterId = page.nextAfterId;
    }
  };

  const promptSuggestion = async ({
    strategy,
    userId,
    address,
  }: {
    strategy: PersonalStrategy;
    userId: string;
    address: string;
  }) => {
    const label = labelOf(strategy);
    await notifyInApp({
      userId,
      title: `We found you in ${label} as ${address}`,
      body: `Turn it on to get your Checkstack alerts in ${label} too, or tell us it is not you. Nothing is sent to ${label} until you choose.`,
      actionUrl: channelsPath,
      collapseKey: `notification.identity.${strategy.qualifiedId}`,
    });
  };

  /**
   * Re-read the directory: refresh suggestions, pause what no longer matches,
   * resume what is back, record coverage. Throws when the directory cannot be
   * listed (nothing is changed then). On the first run after an upgrade it also
   * keeps the old guess for people the directory confirms (see `planLegacyGuess`).
   */
  const syncDirectory = async ({
    strategyId,
  }: {
    strategyId: string;
  }): Promise<{ skipped?: string; suggested: number; paused: number; resumed: number }> => {
    const strategy = requirePersonal(strategyId);
    const directory = strategy.personal.directory;
    await ensureLegacyImported(strategy);
    const empty = { suggested: 0, paused: 0, resumed: 0 };
    if (!directory) return { ...empty, skipped: "no directory" };
    const meta = await strategyService.getStrategyMeta(strategyId);
    const config = await configOf(strategy);
    let current = await settings.get(strategyId);
    if (!meta.enabled || config === undefined) {
      if (!current.legacyValidatedAt) {
        // Nobody was reached on a disabled or unconfigured channel, so there is
        // no old guess to keep.
        await settings.update(strategyId, (s) => ({
          ...s,
          legacyValidatedAt: clock().toISOString(),
        }));
      }
      return { ...empty, skipped: "channel disabled or not configured" };
    }
    const { discovery } = current;
    const matchField = discovery.directoryField ?? directory.emailField;
    const fields = [...new Set([matchField, directory.emailField])];
    const now = clock();
    const failSync = async (error: unknown): Promise<never> => {
      const message = extractErrorMessage(error);
      await settings.update(strategyId, (s) => ({
        ...s,
        lastSync: {
          at: now.toISOString(),
          ok: false,
          error: message.slice(0, 1000),
          notFound: s.lastSync?.notFound ?? 0,
          conflicts: s.lastSync?.conflicts ?? [],
        },
      }));
      throw error;
    };
    let entries: PersonalDirectoryEntry<unknown>[];
    try {
      entries = await listDirectory({ strategy, config, fields });
    } catch (error) {
      return failSync(error);
    }
    const candidates = toCandidates({ strategy, entries, field: matchField });
    const directoryKeys = new Set(candidates.map((c) => c.addressKey));
    let rows = await store.listForStrategy({ strategyId });
    const active = rows.filter((row) => row.status === "active");
    const doubt = implausibleListing({
      entryCount: entries.length,
      activeCount: active.length,
      missingCount: active.filter((row) => !directoryKeys.has(row.addressKey)).length,
    });
    if (doubt !== undefined) return failSync(new Error(doubt));

    const people = await listPeople({
      ...(discovery.mode === "account" && discovery.providerId
        ? { providerId: discovery.providerId }
        : {}),
    });
    const activeHoldersByKey = (all: IdentityRow[]) => {
      const map = new Map<string, Set<string>>();
      for (const row of all) {
        if (row.status !== "active") continue;
        const set = map.get(row.addressKey) ?? new Set<string>();
        set.add(row.userId);
        map.set(row.addressKey, set);
      }
      return map;
    };

    // Upgrade: keep the old guess where the directory confirms it.
    const guess = strategy.personal.legacy?.guess;
    if (!current.legacyValidatedAt && guess) {
      const emailCandidates = toCandidates({ strategy, entries, field: directory.emailField });
      const emailPeople: MatchablePerson[] = people.map((person) => ({
        userId: person.id,
        key: personMatchKey({ mode: "email", ...person }),
      }));
      const { matches: emailMatches } = matchPeople({
        people: emailPeople,
        candidates: emailCandidates,
        claimedElsewhere: activeHoldersByKey(rows),
      });
      const savedPreferences = await strategyService.listUserPreferencesForStrategy(strategyId);
      const prefs = new Map(
        savedPreferences.map((p) => [
          p.userId,
          p.preference,
        ]),
      );
      const withRow = new Set(rows.map((row) => row.userId));
      let kept = 0;
      for (const person of people) {
        if (withRow.has(person.id)) continue;
        if (prefs.get(person.id)?.enabled === false) continue;
        let guessKey: string | undefined;
        try {
          const guessed = guess({ email: person.email, config });
          guessKey =
            guessed === undefined
              ? undefined
              : personalAddressKey({
                  personal: strategy.personal,
                  address: strategy.personal.address.parse(guessed),
                });
        } catch {
          guessKey = undefined;
        }
        const match = emailMatches.get(person.id);
        if (planLegacyGuess({ guessKey, match }) !== "activate" || match?.kind !== "match") continue;
        const inserted = await store.insertIfAbsent({
          row: {
            userId: person.id,
            strategyQualifiedId: strategyId,
            status: "active",
            address: match.candidate.address,
            addressKey: match.candidate.addressKey,
            source: "legacy-guess",
            matchedBy: `email:${directory.emailField}`,
            displayName: match.candidate.displayName ?? null,
            reason: null,
            vouched: false,
            snoozedUntil: null,
            promptedAt: null,
            verifiedAt: null,
          },
          now,
        });
        if (inserted) kept += 1;
      }
      if (kept > 0) {
        logger.info(`[identity] Kept ${kept} ${labelOf(strategy)} address(es) the directory confirmed after the upgrade`);
      }
      rows = await store.listForStrategy({ strategyId });
    }

    // Matching for suggestions (off: none, and no suggestions survive).
    let matches = new Map<string, PersonMatch<unknown>>();
    let conflicts = new Map<string, Set<string>>();
    const matchedBy =
      discovery.mode === "email"
        ? `email:${matchField}`
        : discovery.mode === "account"
          ? `account:${discovery.providerId ?? ""}:${matchField}`
          : undefined;
    if (discovery.mode === "off") {
      await store.removeSuggestions({ strategyId });
      rows = rows.filter((row) => row.status !== "suggested");
    } else {
      const matchable: MatchablePerson[] = people.map((person) => ({
        userId: person.id,
        key: personMatchKey({
          mode: discovery.mode === "account" ? "account" : "email",
          ...person,
        }),
      }));
      ({ matches, conflicts } = matchPeople({
        people: matchable,
        candidates,
        claimedElsewhere: activeHoldersByKey(rows),
      }));
    }

    const operations = reconcileIdentities({
      rows,
      matches,
      matchedBy,
      vouch: discovery.mode === "account" && discovery.vouch,
      directoryKeys,
    });
    /** Whether the directory, asked for this one person, does not know them. */
    const isGone = async (row: IdentityRow): Promise<boolean> => {
      try {
        const entry = await directory.lookup({
          config,
          address: strategy.personal.address.parse(row.address),
          fields: [directory.emailField],
          logger,
        });
        return entry === undefined;
      } catch (error) {
        logger.warn(
          `[identity] Could not confirm that a ${labelOf(strategy)} address is gone: ${extractErrorMessage(error)}`,
        );
        return false;
      }
    };
    const rowByUser = new Map(rows.map((row) => [row.userId, row]));
    const counts = { suggested: 0, paused: 0, resumed: 0 };
    for (const operation of operations) {
      const row = rowByUser.get(operation.userId);
      switch (operation.op) {
        case "suggest": {
          const address = operation.candidate.address;
          // Planned from `row` as read: a person who answered meanwhile wins.
          const suggestion = {
            row: {
              userId: operation.userId,
              strategyQualifiedId: strategyId,
              status: "suggested" as const,
              address,
              addressKey: operation.candidate.addressKey,
              source: "discovery" as const,
              matchedBy: matchedBy ?? null,
              displayName: operation.candidate.displayName ?? null,
              reason: null,
              vouched: operation.vouched,
              snoozedUntil: operation.fresh ? null : (row?.snoozedUntil ?? null),
              promptedAt: operation.fresh ? null : (row?.promptedAt ?? null),
              verifiedAt: null,
              checkedAt: now,
            },
            now,
          };
          const written = row
            ? await store.upsert({ ...suggestion, unchangedSince: row.updatedAt })
            : await store.insertIfAbsent(suggestion);
          if (!written) break;
          if (operation.fresh || !row?.promptedAt) {
            await promptSuggestion({
              strategy,
              userId: operation.userId,
              address: describeAddress({ strategy, address: address }),
            });
            await store.patch({
              userId: operation.userId,
              strategyId,
              set: { promptedAt: now },
              now,
              unchangedSince: now,
            });
          }
          if (operation.fresh) counts.suggested += 1;
          break;
        }
        case "remove-suggestion": {
          await store.remove({
            userId: operation.userId,
            strategyId,
            unchangedSince: row?.updatedAt,
          });
          break;
        }
        case "pause": {
          if (row && operation.reason === "not-found" && !(await isGone(row))) break;
          const paused = await store.patch({
            userId: operation.userId,
            strategyId,
            set: { status: "paused", reason: operation.reason, checkedAt: now, promptedAt: now },
            now,
            unchangedSince: row?.updatedAt,
          });
          if (!paused) break;
          if (row) {
            const address = describeAddress({ strategy, address: row.address });
            await notifyInApp({
              userId: operation.userId,
              title: `${labelOf(strategy)} alerts are paused`,
              body: pauseReasonText({ reason: operation.reason, address, channel: labelOf(strategy) }),
              actionUrl: channelsPath,
              collapseKey: `notification.identity.${strategyId}`,
            });
          }
          counts.paused += 1;
          break;
        }
        case "resume": {
          if (!row) break;
          const holders = await store.activeHolders({
            strategyId,
            addressKey: row.addressKey,
            exceptUserId: operation.userId,
          });
          const pausedAt = row.promptedAt ?? row.updatedAt;
          const needsProof =
            holders.length > 0 || now.getTime() - pausedAt.getTime() > RESUME_WITHIN_MS;
          const written = await store.patch({
            userId: operation.userId,
            strategyId,
            set: needsProof
              ? { reason: "reconfirm", checkedAt: now }
              : { status: "active", reason: null, checkedAt: now },
            now,
            unchangedSince: row.updatedAt,
          });
          if (written && !needsProof) counts.resumed += 1;
          break;
        }
        case "checked": {
          await store.patch({
            userId: operation.userId,
            strategyId,
            set: { checkedAt: now },
            now,
            unchangedSince: row?.updatedAt,
          });
          break;
        }
      }
    }

    const notFound =
      discovery.mode === "off"
        ? 0
        : [...matches.values()].filter((m) => m.kind === "none").length;
    const conflictList = [...conflicts.entries()].slice(0, 50).map(([addressKey, users]) => {
      const candidate = candidates.find((c) => c.addressKey === addressKey);
      return {
        addressKey,
        address: candidate ? describeAddress({ strategy, address: candidate.address }) : addressKey,
        userIds: [...users].slice(0, 50),
      };
    });
    current = await settings.update(strategyId, (s) => ({
      ...s,
      lastSync: { at: now.toISOString(), ok: true, notFound, conflicts: conflictList },
      ...(s.legacyValidatedAt ? {} : { legacyValidatedAt: now.toISOString() }),
    }));
    return counts;
  };

  /** Invite everyone not connected yet: one in-app message each. */
  const invite = async ({ strategyId }: { strategyId: string }): Promise<number> => {
    const strategy = requirePersonal(strategyId);
    const label = labelOf(strategy);
    const existing = await store.listForStrategy({ strategyId });
    const rows = new Map(existing.map((row) => [row.userId, row]));
    const people = await listPeople({});
    const now = clock();
    let invited = 0;
    for (const person of people) {
      const row = rows.get(person.id);
      if (row?.status === "active") continue;
      if (row?.status === "suggested") {
        await promptSuggestion({ strategy, userId: person.id, address: describeAddress({ strategy, address: row.address }) });
        await store.patch({ userId: person.id, strategyId, set: { promptedAt: now }, now });
      } else {
        await notifyInApp({
          userId: person.id,
          title: `Get your Checkstack alerts in ${label}`,
          body: `Your administrator invites you to connect your ${label} account. It takes a minute: open your channels and follow the steps.`,
          actionUrl: channelsPath,
          collapseKey: `notification.identity.${strategyId}`,
        });
      }
      invited += 1;
    }
    return invited;
  };

  /** Strategies the platform manages identities for (sync / import loops). */
  const strategiesWithDirectory = () =>
    personalStrategies().filter((s) => s.personal.directory !== undefined);

  // ── Service API (another plugin resolving / vouching identities) ──────

  /** Every ACTIVE identity of a channel, for another plugin to resolve. */
  const listActiveIdentities = async ({
    strategyId,
  }: {
    strategyId: string;
  }): Promise<Array<{ userId: string; address: unknown }>> => {
    requirePersonal(strategyId);
    const rows = await store.listForStrategy({ strategyId });
    return rows
      .filter((row) => row.status === "active")
      .map((row) => ({ userId: row.userId, address: row.address }));
  };

  /**
   * Vouch a channel identity for a user (an admin-mapped link, NOT proof by the
   * person): stores an active `vouched` row, the same store a proven sign-in
   * uses. Refused when the address is already an active identity of another
   * user, so two people never share one address.
   */
  const vouchIdentity = async ({
    userId,
    strategyId,
    address,
    matchedBy,
  }: {
    userId: string;
    strategyId: string;
    address: unknown;
    matchedBy?: string;
  }): Promise<{ ok: boolean; reason: string | null }> => {
    const strategy = requirePersonal(strategyId);
    const parsed = strategy.personal.address.safeParse(address);
    if (!parsed.success) return { ok: false, reason: "not-an-address" };
    const addressKey = personalAddressKey({ personal: strategy.personal, address: parsed.data });
    const holders = await store.activeHolders({
      strategyId,
      addressKey,
      exceptUserId: userId,
    });
    if (holders.length > 0) return { ok: false, reason: "address-taken" };
    const now = clock();
    const written = await store.upsert({
      row: {
        userId,
        strategyQualifiedId: strategyId,
        status: "active",
        address: parsed.data,
        addressKey,
        source: "vouched",
        matchedBy: matchedBy ?? null,
        displayName: null,
        reason: null,
        vouched: true,
        snoozedUntil: null,
        promptedAt: null,
        verifiedAt: now,
        checkedAt: now,
      },
      now,
    });
    return written ? { ok: true, reason: null } : { ok: false, reason: "address-taken" };
  };

  return {
    personalStrategies,
    ensureLegacyImported,
    contactsFor,
    provenContactsOf,
    getMine,
    startCode,
    confirmCode,
    respond,
    disconnect,
    startSignIn,
    completeSignIn,
    getClientMetadataDocument,
    getAdmin,
    updateSettings,
    probeAfterSave,
    syncDirectory,
    invite,
    listActiveIdentities,
    vouchIdentity,
    strategiesWithDirectory,
    pruneSignIns: () => store.pruneSignIns({ now: clock() }),
    removeUser: ({ userId }: { userId: string }) => store.removeAllOfUser({ userId }),
  };
}

export type IdentityService = ReturnType<typeof createIdentityService>;

/** Settings helper re-exported for the router (coverage readers). */
export { type IdentitySettings } from "./identity-settings";