/**
 * Keeps the "Phone calls are not working" problem true: from the calls as they
 * fail or work, and from a connection check of the active provider that places
 * no call (on a schedule, and right after the settings are saved).
 */
import type { ProblemKindHandle } from "@checkstack/problems-backend-api";
import type {
  ProblemEvidenceOf,
  ProblemKeyOf,
} from "@checkstack/problems-common";
import {
  extractErrorMessage,
  resolveText,
  type Logger,
} from "@checkstack/common";
import type {
  PhoneConnectionTestOutcome,
  VoiceProvider,
} from "@checkstack/voice-backend-api";
import type { CallFailure, phoneProviderProblem } from "@checkstack/voice-common";
import {
  applyObservation,
  type HealthObservation,
  type ProviderHealthState,
} from "./provider-health";
import type { ProviderHealthStore } from "./provider-health-store";
import { buildPhoneProviderReport } from "./problems";

/** One glitch must not alarm anybody: a failed check is repeated after this long. */
export const CONFIRM_DELAY_MS = 30_000;

type Key = ProblemKeyOf<typeof phoneProviderProblem>;
type Evidence = ProblemEvidenceOf<typeof phoneProviderProblem>;

export interface ProviderMonitorDeps {
  store: ProviderHealthStore;
  problems: Pick<
    ProblemKindHandle<Key, Evidence>,
    "report" | "findActive" | "listActiveKeys" | "closeActive"
  >;
  providers: { get(id: string): VoiceProvider | undefined };
  providerConfig: {
    getActiveId(): Promise<string | undefined>;
    isConfigured(args: { providerId: string }): Promise<boolean>;
    resolve(args: { providerId: string }): Promise<unknown>;
  };
  /** For a provider on which Checkstack speaks: why no voice can be used, or undefined. */
  voiceProblem: () => Promise<string | undefined>;
  /** Whether a call of the provider is running: it is the evidence then, and a check could disturb it. */
  hasLiveCall: (args: { providerId: string }) => Promise<boolean>;
  logger: Logger;
  now?: () => Date;
  wait?: (ms: number) => Promise<void>;
}

type CheckOutcome =
  | { ok: true; checked: "setup" | "reach" | "sign-in" | "call" }
  | { ok: false; failure: CallFailure };

const providerFailure = (message: string): CheckOutcome => ({
  ok: false,
  failure: { cause: "provider", stage: "setup", message: message.slice(0, 500) },
});

export function createProviderMonitor({
  store,
  problems,
  providers,
  providerConfig,
  voiceProblem,
  hasLiveCall,
  logger,
  now = () => new Date(),
  wait = (ms) => new Promise((resolve) => setTimeout(resolve, ms)),
}: ProviderMonitorDeps) {
  const nameOf = (providerId: string) => {
    const provider = providers.get(providerId);
    return provider ? resolveText(provider.label) : "Phone provider";
  };

  /** Store one observation of the ACTIVE provider and tell the problem platform. */
  async function observe({
    providerId,
    observation,
  }: {
    providerId: string;
    observation: HealthObservation;
  }): Promise<void> {
    // One problem per configured, active provider: a late call of a replaced one says nothing.
    if ((await providerConfig.getActiveId()) !== providerId) return;
    const step = await store.update({
      providerId,
      change: (previous) => {
        const next = applyObservation({ state: previous, observation });
        return { state: next.state, result: { ...next, previous } };
      },
    });
    if (step.report === "none") return;
    await report({
      providerId,
      condition: step.report,
      // A clear still says what had gone wrong.
      state: step.report === "clear" ? step.previous : step.state,
      observedAt: observation.at,
    });
  }

  async function report({
    providerId,
    condition,
    state,
    observedAt,
  }: {
    providerId: string;
    condition: "bad" | "clear";
    state: ProviderHealthState;
    observedAt: Date;
  }): Promise<void> {
    await problems.report(
      buildPhoneProviderReport({
        providerId,
        providerName: nameOf(providerId),
        condition,
        state,
        observedAt,
      }),
    );
  }

  /** The check itself. Places no call and never throws. */
  async function probe({
    provider,
  }: {
    provider: VoiceProvider;
  }): Promise<CheckOutcome> {
    const name = resolveText(provider.label);
    if (!(await providerConfig.isConfigured({ providerId: provider.id }))) {
      return providerFailure(`The ${name} provider is not set up yet.`);
    }
    let config: unknown;
    try {
      config = await providerConfig.resolve({ providerId: provider.id });
    } catch (error) {
      return providerFailure(extractErrorMessage(error));
    }
    if (provider.capabilities?.usesPlatformSpeech === true) {
      const problem = await voiceProblem();
      if (problem !== undefined) return providerFailure(problem);
    }
    if (!provider.testConnection) return { ok: true, checked: "setup" };
    try {
      const outcome: PhoneConnectionTestOutcome = await provider.testConnection({
        config,
        to: "",
      });
      return outcome.ok
        ? { ok: true, checked: outcome.checked }
        : { ok: false, failure: outcome.failure };
    } catch (error) {
      // A provider must answer with an outcome; a throw tells us nothing.
      logger.warn(
        `[voice] The connection check of ${name} could not run: ${extractErrorMessage(error)}`,
      );
      return {
        ok: false,
        failure: { cause: "unknown", message: "The check could not run." },
      };
    }
  }

  /** Close the problems of providers that no longer place calls. */
  async function closeReplaced({ activeId }: { activeId: string | undefined }) {
    for (const key of await problems.listActiveKeys()) {
      if (key.providerId === activeId) continue;
      await problems.closeActive({
        key,
        reason: "This phone provider no longer places calls.",
      });
      await store.update({
        providerId: key.providerId,
        change: (state) => ({
          state: {
            ...state,
            stage: null,
            message: null,
            failingSince: null,
            unknownDestinations: [],
            unknownAlerts: [],
            failedAlerts: [],
            signInFailures: 0,
            nextProbeAt: null,
            resetAt: now(),
          },
          result: undefined,
        }),
      });
    }
  }

  return {
    observe,

    /**
     * Check the active provider. `scheduled` respects the back-off and leaves a
     * running call alone; `settings` (saved or switched) forgets the back-off
     * and what was known, and answers for the new settings at once.
     */
    async check({
      trigger,
    }: {
      trigger: "scheduled" | "settings";
    }): Promise<void> {
      const activeId = await providerConfig.getActiveId();
      await closeReplaced({ activeId });
      if (activeId === undefined) return;
      const provider = providers.get(activeId);
      if (!provider) return;
      const startedAt = now();
      if (trigger === "settings") {
        await store.update({
          providerId: activeId,
          change: (state) => ({
            state: {
              ...state,
              unknownDestinations: [],
              unknownAlerts: [],
              signInFailures: 0,
              nextProbeAt: null,
              resetAt: startedAt,
            },
            result: undefined,
          }),
        });
      } else {
        const state = await store.read({ providerId: activeId });
        if (state.nextProbeAt && state.nextProbeAt > startedAt) return;
        if (await hasLiveCall({ providerId: activeId })) return;
      }
      let outcome = await probe({ provider });
      // Confirm before opening. A rejected sign-in is not repeated: it is no
      // glitch, and every try counts toward locking the account.
      if (
        !outcome.ok &&
        outcome.failure.cause === "provider" &&
        outcome.failure.stage !== "sign-in" &&
        (await problems.findActive({ providerId: activeId })) === null
      ) {
        await wait(CONFIRM_DELAY_MS);
        outcome = await probe({ provider });
      }
      await observe({
        providerId: activeId,
        observation: {
          at: startedAt,
          source: "check",
          ...(outcome.ok
            ? { ...outcome, authoritative: trigger === "settings" }
            : outcome),
        },
      });
    },

    /** What is known about the active provider now, for its settings page. */
    async status() {
      const providerId = await providerConfig.getActiveId();
      if (providerId === undefined) return;
      const state = await store.read({ providerId });
      if (state.stage === null) return;
      const problem = await problems.findActive({ providerId });
      return {
        providerId,
        providerName: nameOf(providerId),
        stage: state.stage,
        reason: state.message ?? "",
        since: state.failingSince ?? now(),
        failedAlertCalls: state.failedAlerts.length,
        problemId: problem?.id,
      };
    },
  };
}

export type ProviderMonitor = ReturnType<typeof createProviderMonitor>;
