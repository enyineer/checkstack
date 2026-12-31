import { requiredMessage, SECRET_CLEAR_SENTINEL } from "@checkstack/common";
import {
  DEFAULT_TEAM_CHANNEL_SCHEDULE,
  type TeamChannelCodeResult,
  type TeamChannelSchedule,
} from "@checkstack/notification-common";

/**
 * Pure rules of the team channel setup page (add and edit): which step the
 * page is on, what the save bar's primary action does, which sections cannot
 * be used yet, what blocks the primary action and when a code may be sent
 * again. See `teamChannelSetup.logic.test.ts`.
 */

/** Anchor prefix of the page's sections. */
export const TEAM_CHANNEL_PREFIX = "tc";
/** `idPrefix` of the address form's fields. */
export const TEAM_CHANNEL_FIELD_PREFIX = "tc-address";
/** DOM id of the name input (the "Enter a name." issue jumps here). */
export const TEAM_CHANNEL_NAME_ANCHOR = "tc-name";
/** DOM id of the code input. */
export const TEAM_CHANNEL_CODE_ANCHOR = "tc-code";
/** DOM id of the Delivery section (the quiet hours issue jumps here). */
export const TEAM_CHANNEL_DELIVERY_ANCHOR = `${TEAM_CHANNEL_PREFIX}-section-delivery`;

/** The sections the page adds to the connector kit's own Type section. */
export type TeamChannelSectionId = "destination" | "verify" | "delivery";

export const TEAM_CHANNEL_SECTIONS = [
  { id: "destination", title: "Destination" },
  { id: "verify", title: "Verify" },
  { id: "delivery", title: "Delivery" },
] as const satisfies ReadonlyArray<{ id: TeamChannelSectionId; title: string }>;

/** How long "Send again" stays off after a code was sent. */
export const TEAM_CHANNEL_CODE_COOLDOWN_MS = 30_000;

/** The step of the flow the page is on. */
export type TeamChannelStep = "type" | "destination" | "verify" | "delivery";

/** What the flow knows so far. */
export interface TeamChannelProgress {
  mode: "create" | "edit";
  /** A type is chosen (always true when editing). */
  typeChosen: boolean;
  /** The channel exists on the server (always true when editing). */
  created: boolean;
  /** A code was sent and its challenge waits to be typed. */
  codeSent: boolean;
  verified: boolean;
}

/**
 * The step in front of the user: choose a type, describe the destination,
 * confirm the code, then set the delivery. Each is done when the next starts.
 */
export function activeStep({ progress }: { progress: TeamChannelProgress }): TeamChannelStep {
  if (!progress.typeChosen) return "type";
  if (!progress.created) return "destination";
  if (!progress.verified) return "verify";
  return "delivery";
}

const STEP_TITLES: ReadonlyArray<{ step: TeamChannelStep; title: string }> = [
  { step: "type", title: "Type" },
  { step: "destination", title: "Destination" },
  { step: "verify", title: "Verify" },
  { step: "delivery", title: "Delivery" },
];

/** `Step 2 of 4: Destination`, for the save bar while adding a channel. */
export function stepPosition({ progress }: { progress: TeamChannelProgress }): string {
  const step = activeStep({ progress });
  const index = STEP_TITLES.findIndex((entry) => entry.step === step);
  return `Step ${index + 1} of ${STEP_TITLES.length}: ${STEP_TITLES[index]?.title ?? ""}`;
}

/**
 * Why a section cannot be used yet (it shows its summary and this hint,
 * collapsed), or undefined when it can. After the channel was added in the
 * create flow the destination is fixed: changing it is an edit.
 */
export function sectionHint({
  progress,
  section,
  destinationSummary,
}: {
  progress: TeamChannelProgress;
  section: TeamChannelSectionId;
  /** What the fixed destination reads as (name and address). */
  destinationSummary: string;
}): string | undefined {
  switch (section) {
    case "destination": {
      if (!progress.typeChosen) return "Choose a type first";
      if (progress.mode === "create" && progress.created) return destinationSummary;
      return undefined;
    }
    case "verify": {
      if (!progress.created) return "Send the code first";
      return undefined;
    }
    case "delivery": {
      if (progress.mode === "create" && !progress.verified) {
        return "Available after the channel is verified";
      }
      return undefined;
    }
  }
}

/** What the save bar's primary action does right now. */
export type TeamChannelAction =
  | { kind: "create"; label: "Send code" }
  | { kind: "send-code"; label: "Send code" }
  | { kind: "confirm"; label: "Confirm channel" }
  | { kind: "save"; label: "Save" | "Save and send code" };

/**
 * The primary action of the save bar. Create: add the channel and send its
 * code, confirm the code, then save the delivery. Edit: confirm a code that is
 * on its way, else save the changes (an address change also sends a code), else
 * send the code of an unconfirmed channel.
 */
export function primaryAction({
  progress,
  draftDirty,
  addressTouched,
}: {
  progress: TeamChannelProgress;
  /** Edit: the draft differs from the saved channel. */
  draftDirty: boolean;
  /** Edit: the address was changed (saving it needs a new code). */
  addressTouched: boolean;
}): TeamChannelAction {
  if (progress.mode === "create") {
    if (!progress.created) return { kind: "create", label: "Send code" };
    if (!progress.verified) {
      return progress.codeSent
        ? { kind: "confirm", label: "Confirm channel" }
        : { kind: "send-code", label: "Send code" };
    }
    return { kind: "save", label: "Save" };
  }
  if (!progress.verified && progress.codeSent && !addressTouched) {
    return { kind: "confirm", label: "Confirm channel" };
  }
  if (draftDirty) {
    return { kind: "save", label: addressTouched ? "Save and send code" : "Save" };
  }
  if (!progress.verified) return { kind: "send-code", label: "Send code" };
  return { kind: "save", label: "Save" };
}

/** A blocker of the primary action, anchored where it is fixed. */
export interface TeamChannelIssue {
  section: TeamChannelSectionId;
  anchor: string;
  message: string;
}

/**
 * What blocks the primary action, only for the step it acts on: the name and
 * the address before the channel is added (and, when editing, whatever was
 * changed), the code before it is confirmed, the quiet hours before the
 * delivery is saved.
 */
export function setupIssues({
  progress,
  action,
  name,
  addressIssues,
  addressTouched,
  code,
  scheduleProblem,
}: {
  progress: TeamChannelProgress;
  action: TeamChannelAction;
  name: string;
  /** Invalid address fields (already mapped to the destination section). */
  addressIssues: ReadonlyArray<TeamChannelIssue>;
  addressTouched: boolean;
  code: string;
  scheduleProblem: string | undefined;
}): TeamChannelIssue[] {
  const issues: TeamChannelIssue[] = [];
  const describing = action.kind === "create" || (progress.mode === "edit" && action.kind === "save");
  if (describing) {
    // Until a type is chosen the name field is not on the page yet; the type
    // comes first, so do not ask for a field the person cannot see.
    if (progress.typeChosen && name.trim() === "") {
      issues.push({
        section: "destination",
        anchor: TEAM_CHANNEL_NAME_ANCHOR,
        message: requiredMessage({ field: "name" }),
      });
    }
    if (action.kind === "create" || addressTouched) issues.push(...addressIssues);
  }
  if (action.kind === "confirm" && code.trim() === "") {
    issues.push({ section: "verify", anchor: TEAM_CHANNEL_CODE_ANCHOR, message: requiredMessage({ field: "the code" }) });
  }
  const saving = action.kind === "save";
  if (saving && scheduleProblem) {
    issues.push({ section: "delivery", anchor: TEAM_CHANNEL_DELIVERY_ANCHOR, message: scheduleProblem });
  }
  return issues;
}

/** One line of the save bar saying what the primary action does. */
export function saveSummary({
  action,
  typeLabel,
  name,
}: {
  action: TeamChannelAction;
  typeLabel: string | undefined;
  name: string;
}): string {
  const label = name.trim() || "the channel";
  switch (action.kind) {
    case "create": {
      return typeLabel
        ? `Adds ${label} (${typeLabel}) to the team and sends it a 6-digit code.`
        : "Adds the channel to the team and sends it a 6-digit code.";
    }
    case "send-code": {
      return `Sends ${label} a new 6-digit code.`;
    }
    case "confirm": {
      return `Checks the code. ${label} receives the team's alerts once it is right.`;
    }
    case "save": {
      return action.label === "Save and send code"
        ? `Saves ${label} and sends a code to its new address. It receives nothing until you confirm it.`
        : `Saves ${label}.`;
    }
  }
}

/** The moment "Send again" works again after a code result. */
export function nextCodeAt({
  result,
  now,
}: {
  result: TeamChannelCodeResult;
  now: number;
}): number {
  switch (result.status) {
    case "sent": {
      return now + TEAM_CHANNEL_CODE_COOLDOWN_MS;
    }
    case "rate-limited": {
      return now + Math.max(0, result.retryAfterMs);
    }
    case "failed": {
      return now;
    }
  }
}

/** Whole seconds left before a code may be sent again (0 when it may). */
export function resendRemainingSeconds({
  now,
  availableAt,
}: {
  now: number;
  availableAt: number | undefined;
}): number {
  if (availableAt === undefined) return 0;
  return Math.max(0, Math.ceil((availableAt - now) / 1000));
}

/** Label of the resend button: counts down while it is off. */
export function resendLabel({ remainingSeconds }: { remainingSeconds: number }): string {
  return remainingSeconds > 0 ? `Send again in ${remainingSeconds} s` : "Send again";
}

/** Create flow: the delivery was changed from its default (so it must be saved). */
export function scheduleChanged({ schedule }: { schedule: TeamChannelSchedule }): boolean {
  return JSON.stringify(schedule) !== JSON.stringify(DEFAULT_TEAM_CHANNEL_SCHEDULE);
}

/** True when two address values differ (an address is plain JSON). */
export function addressChanged({
  initial,
  value,
}: {
  initial: Record<string, unknown>;
  value: Record<string, unknown>;
}): boolean {
  return JSON.stringify(initial) !== JSON.stringify(value);
}

/**
 * Create flow, before the channel exists: the page holds something worth
 * asking about before it is left. After the channel was added the page asks
 * only while the code is unconfirmed (the channel then waits for it).
 */
export function createDirty({
  progress,
  name,
  addressDirty,
  scheduleDirty,
}: {
  progress: TeamChannelProgress;
  name: string;
  addressDirty: boolean;
  scheduleDirty: boolean;
}): boolean {
  if (!progress.created) return progress.typeChosen && (name.trim() !== "" || addressDirty);
  if (!progress.verified) return true;
  return scheduleDirty;
}

/**
 * The address secrets a blank input keeps on an edit: only those the channel
 * stores. A secret never saved stays empty (not "stored"); create keeps none.
 */
export function teamChannelKeptSecrets({
  mode,
  channel,
}: {
  mode: "create" | "edit";
  channel: { storedAddressSecretFields: readonly string[] } | undefined;
}): string[] {
  return mode === "edit" ? [...(channel?.storedAddressSecretFields ?? [])] : [];
}

/**
 * The address after a destination was picked from the list. It replaces the
 * whole address, so a stored secret it does not carry (the webhook URL of the
 * old destination) is removed instead of kept by its blank field.
 */
export function pickedAddress({
  picked,
  keptSecrets,
}: {
  picked: Record<string, unknown>;
  keptSecrets: readonly string[];
}): Record<string, unknown> {
  return {
    ...Object.fromEntries(
      keptSecrets
        .filter((path) => !path.includes("."))
        .map((key) => [key, SECRET_CLEAR_SENTINEL]),
    ),
    ...picked,
  };
}
