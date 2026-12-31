/**
 * What the calls and connection checks of the active phone provider say about
 * it. Pure: the stored state goes in, the next state and what to report come
 * out, so every pod decides the same from the same row.
 *
 * - A `provider` failure opens the problem at once.
 * - A `callee` failure means the provider worked.
 * - An `unknown` failure (a refusal that may be about one destination) opens
 *   only when it hit {@link UNKNOWN_DESTINATIONS_TO_OPEN} different
 *   destinations or {@link UNKNOWN_ALERTS_TO_OPEN} different alerts without a
 *   working call in between.
 * - A success closes it when it got at least as far as the failure did: a
 *   check that only saw the server answer does not close a rejected sign-in.
 */
import { createHash } from "node:crypto";
import {
  PHONE_CHECK_STAGES,
  type CallFailure,
  type PhoneCheckStage,
} from "@checkstack/voice-common";

export const UNKNOWN_DESTINATIONS_TO_OPEN = 2;
export const UNKNOWN_ALERTS_TO_OPEN = 3;

/** Checks after a rejected sign-in wait this long, so an account is not locked. */
export const SIGN_IN_BACKOFF_MINUTES = [5, 15, 60] as const;

/** Bounds of the remembered alerts and destinations. */
const MAX_REMEMBERED = 500;

export interface ProviderHealthState {
  /** The stage the provider is broken at, or null while it is not known to be broken. */
  stage: PhoneCheckStage | null;
  message: string | null;
  failingSince: Date | null;
  /** Hashes of destinations of unexplained failures since the last working call. */
  unknownDestinations: string[];
  /** Alerts (or test calls) of unexplained failures since the last working call. */
  unknownAlerts: string[];
  /** Alert calls that failed for a reason on the provider's side. */
  failedAlerts: string[];
  signInFailures: number;
  /** No scheduled check before this (back-off after a rejected sign-in). */
  nextProbeAt: Date | null;
  lastSuccessAt: Date | null;
  /** The settings were saved then: anything observed before says nothing anymore. */
  resetAt: Date | null;
}

export const HEALTHY_STATE: ProviderHealthState = {
  stage: null,
  message: null,
  failingSince: null,
  unknownDestinations: [],
  unknownAlerts: [],
  failedAlerts: [],
  signInFailures: 0,
  nextProbeAt: null,
  lastSuccessAt: null,
  resetAt: null,
};

export type HealthObservation = {
  /** When it happened; for a check, when it started. */
  at: Date;
  source: "call" | "check";
} & (
  | {
      ok: true;
      checked: PhoneCheckStage;
      /** The first check after the settings were saved: it replaces what was known. */
      authoritative?: boolean;
    }
  | {
      ok: false;
      failure: CallFailure;
      /** Of a call: the number dialed (stored only as a hash). */
      destination?: string;
      /** Of an alert call: its notification. Redials share it. */
      alertId?: string;
      /** Of a call: identifies it when it is no alert. */
      callId?: string;
    }
);

export interface HealthStep {
  state: ProviderHealthState;
  /** What the problem platform should be told. */
  report: "bad" | "clear" | "none";
}

const rank = (stage: PhoneCheckStage) => PHONE_CHECK_STAGES.indexOf(stage);

const remember = (list: string[], value: string | undefined) =>
  value === undefined || list.includes(value)
    ? list
    : [...list, value].slice(-MAX_REMEMBERED);

const hashDestination = (destination: string) =>
  createHash("sha256").update(destination).digest("hex").slice(0, 16);

/** The redials of a call end in `-r<n>`: they are the same attempt to reach somebody. */
const baseCallId = (callId: string) => callId.replace(/-r\d+$/, "");

export function backoffUntil({
  signInFailures,
  at,
}: {
  signInFailures: number;
  at: Date;
}): Date {
  const index =
    Math.min(Math.max(signInFailures, 1), SIGN_IN_BACKOFF_MINUTES.length) - 1;
  const minutes = SIGN_IN_BACKOFF_MINUTES[index] ?? SIGN_IN_BACKOFF_MINUTES[0];
  return new Date(at.getTime() + minutes * 60_000);
}

function succeeded({
  state,
  at,
  checked,
  authoritative,
}: {
  state: ProviderHealthState;
  at: Date;
  checked: PhoneCheckStage;
  authoritative: boolean;
}): HealthStep {
  const callWorked = checked === "call";
  if (
    state.stage !== null &&
    !authoritative &&
    rank(checked) < rank(state.stage)
  ) {
    return { state, report: "none" };
  }
  const forget = callWorked || authoritative || state.stage !== null;
  return {
    state: {
      ...state,
      stage: null,
      message: null,
      failingSince: null,
      signInFailures: 0,
      nextProbeAt: null,
      lastSuccessAt: callWorked ? at : state.lastSuccessAt,
      ...(forget
        ? { unknownDestinations: [], unknownAlerts: [], failedAlerts: [] }
        : {}),
    },
    report: "clear",
  };
}

function broken({
  state,
  at,
  stage,
  message,
  alertId,
  source,
}: {
  state: ProviderHealthState;
  at: Date;
  stage: PhoneCheckStage;
  message: string;
  alertId: string | undefined;
  source: HealthObservation["source"];
}): HealthStep {
  // Only checks lengthen the wait: ten alert calls in one minute are one bad password.
  let signInFailures = 0;
  if (stage === "sign-in") {
    signInFailures =
      source === "check"
        ? state.signInFailures + 1
        : Math.max(state.signInFailures, 1);
  }
  return {
    state: {
      ...state,
      stage,
      message,
      failingSince: state.failingSince ?? at,
      failedAlerts: remember(state.failedAlerts, alertId),
      signInFailures,
      nextProbeAt:
        stage === "sign-in" ? backoffUntil({ signInFailures, at }) : null,
    },
    report: "bad",
  };
}

export function applyObservation({
  state,
  observation,
}: {
  state: ProviderHealthState;
  observation: HealthObservation;
}): HealthStep {
  const { at, source } = observation;
  // Saved settings, or a call that worked since, outdate a slow answer.
  if (state.resetAt && at < state.resetAt) return { state, report: "none" };
  if (observation.ok) {
    // A check that started before the failure was seen says nothing about it.
    if (source === "check" && state.failingSince && at < state.failingSince) {
      return { state, report: "none" };
    }
    return succeeded({
      state,
      at,
      checked: observation.checked,
      authoritative: observation.authoritative ?? false,
    });
  }
  const { failure, alertId } = observation;
  if (failure.cause === "callee") {
    return succeeded({ state, at, checked: "call", authoritative: false });
  }
  if (state.lastSuccessAt && at < state.lastSuccessAt) {
    return { state, report: "none" };
  }
  if (failure.cause === "provider") {
    return broken({
      state,
      at,
      stage: failure.stage,
      message: failure.message,
      alertId,
      source,
    });
  }
  // Unknown: a check has no destination, so it proves nothing either way.
  if (source === "check") return { state, report: "none" };
  const counted: ProviderHealthState = {
    ...state,
    unknownDestinations: remember(
      state.unknownDestinations,
      observation.destination === undefined
        ? undefined
        : hashDestination(observation.destination),
    ),
    unknownAlerts: remember(
      state.unknownAlerts,
      alertId ??
        (observation.callId === undefined
          ? undefined
          : baseCallId(observation.callId)),
    ),
    failedAlerts: remember(state.failedAlerts, alertId),
  };
  if (state.stage !== null) return { state: counted, report: "bad" };
  const repeated =
    counted.unknownDestinations.length >= UNKNOWN_DESTINATIONS_TO_OPEN ||
    counted.unknownAlerts.length >= UNKNOWN_ALERTS_TO_OPEN;
  if (!repeated) return { state: counted, report: "none" };
  return broken({
    state: counted,
    at,
    stage: "call",
    message: failure.message,
    alertId,
    source,
  });
}
