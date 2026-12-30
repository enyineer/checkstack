import type { ReactNode } from "react";
import type { Tone } from "./tone";

/**
 * The wording of every question the app asks before it does something:
 * "Verb name?" as the title, one sentence on what happens, and the same verb
 * on the button. Callers pass facts (what, its name, what happens), never
 * finished titles or button texts.
 */

interface ActionWording {
  /** The question: "Revoke CI token?" */
  title: (props: { name: string }) => string;
  /** The button: "Revoke token". */
  button: (props: { type?: string }) => string;
  /** The button while it runs: "Revoking...". */
  running: string;
  /** `danger` (red) when something is lost, `neutral` (dark) otherwise. */
  tone: Extract<Tone, "danger" | "warning" | "neutral">;
  /**
   * For a question where staying is the usual answer: the text of the button
   * that stays. It is then the filled, focused one.
   */
  stay?: string;
}

function plainVerb({
  verb,
  running,
  tone,
}: {
  verb: string;
  running: string;
  tone: ActionWording["tone"];
}): ActionWording {
  return {
    title: ({ name }) => `${verb} ${name}?`,
    button: ({ type }) => (type ? `${verb} ${type}` : verb),
    running: `${running}...`,
    tone,
  };
}

/** `delete` has its own helper, `confirmDelete`, because it must say what is lost. */
const DELETE_WORDING = plainVerb({ verb: "Delete", running: "Deleting", tone: "danger" });

/**
 * The fixed list of actions that ask first. Asking is for what loses something
 * or what other people notice; pause, mute, follow or turn on do not ask.
 * A new action is one new line here.
 */
export const CONFIRM_ACTIONS = {
  /** A token or link stops working. */
  revoke: plainVerb({ verb: "Revoke", running: "Revoking", tone: "danger" }),
  /** Taken off a list; the thing itself still exists. */
  remove: plainVerb({ verb: "Remove", running: "Removing", tone: "danger" }),
  /** The old secret or token stops working. */
  replace: plainVerb({ verb: "Replace", running: "Replacing", tone: "danger" }),
  /** The link to another service ends. */
  disconnect: plainVerb({ verb: "Disconnect", running: "Disconnecting", tone: "danger" }),
  /** The account stops working until somebody enables it again. */
  disable: plainVerb({ verb: "Disable", running: "Disabling", tone: "danger" }),
  uninstall: plainVerb({ verb: "Uninstall", running: "Uninstalling", tone: "danger" }),
  /** Unused files are deleted. */
  cleanUp: plainVerb({ verb: "Clean up", running: "Cleaning up", tone: "danger" }),
  /** New log lines are counted, not kept. */
  stopStoring: plainVerb({ verb: "Stop storing", running: "Stopping", tone: "danger" }),
  signOut: plainVerb({ verb: "Sign out", running: "Signing out", tone: "danger" }),
  takeOffline: {
    title: ({ name }) => `Take ${name} offline?`,
    button: () => "Take offline",
    running: "Taking it offline...",
    tone: "danger",
  },
  makeAdministrator: {
    title: ({ name }) => `Make ${name} an administrator?`,
    button: () => "Make administrator",
    running: "Saving...",
    tone: "neutral",
  },
  makeTeamManager: {
    title: ({ name }) => `Make ${name} a team manager?`,
    button: () => "Make manager",
    running: "Saving...",
    tone: "neutral",
  },
  changeRole: {
    title: ({ name }) => `Change the role of ${name}?`,
    button: () => "Change role",
    running: "Saving...",
    tone: "neutral",
  },
  /** Everybody but the listed teams stops seeing it. */
  makePrivate: {
    title: ({ name }) => `Make ${name} private?`,
    button: () => "Make private",
    running: "Saving...",
    tone: "warning",
  },
  endPrivate: {
    title: ({ name }) => `Show ${name} to everyone?`,
    button: () => "Show to everyone",
    running: "Saving...",
    tone: "warning",
  },
  alertOnCall: {
    title: ({ name }) => `Alert the people on call for ${name}?`,
    button: () => "Alert the people on call",
    running: "Alerting...",
    tone: "neutral",
  },
  resolve: plainVerb({ verb: "Resolve", running: "Resolving", tone: "neutral" }),
  complete: plainVerb({ verb: "Complete", running: "Completing", tone: "neutral" }),
  /** A linked account may sign in as the person. */
  approve: plainVerb({ verb: "Approve", running: "Approving", tone: "neutral" }),
  /** Accounts of another product are matched to people here. */
  link: plainVerb({ verb: "Link", running: "Linking", tone: "neutral" }),
  invite: plainVerb({ verb: "Invite", running: "Inviting", tone: "neutral" }),
  /** The reader takes rights away from themselves. */
  lower: plainVerb({ verb: "Lower", running: "Lowering", tone: "warning" }),
  /** A certificate no longer counts as safe. */
  stopTrusting: {
    title: ({ name }) => `Stop trusting ${name}?`,
    button: () => "Stop trusting",
    running: "Saving...",
    tone: "danger",
  },
  markVerified: {
    title: ({ name }) => `Mark ${name} as verified?`,
    button: () => "Mark as verified",
    running: "Saving...",
    tone: "neutral",
  },
  /** Only on a page with unsaved edits, where the switch does not save them. */
  pause: plainVerb({ verb: "Pause", running: "Pausing", tone: "warning" }),
  /** The thing is saved, but a last step is still open. Nothing is discarded. */
  leaveUnfinished: {
    title: ({ name }) => `Leave without ${name}?`,
    button: () => "Leave",
    running: "Leaving...",
    tone: "warning",
    stay: "Stay here",
  },
  /** A value that is shown once was not copied yet. */
  closeUncopied: {
    title: ({ name }) => `Close without copying ${name}?`,
    button: () => "Close",
    running: "Closing...",
    tone: "warning",
    stay: "Go back",
  },
  install: plainVerb({ verb: "Install", running: "Installing", tone: "neutral" }),
  upgrade: plainVerb({ verb: "Upgrade", running: "Upgrading", tone: "neutral" }),
  downgrade: plainVerb({ verb: "Downgrade", running: "Downgrading", tone: "warning" }),
  reinstall: plainVerb({ verb: "Reinstall", running: "Reinstalling", tone: "neutral" }),
  /** Edits that other people notice; the button reads like the one that asked. */
  saveChanges: {
    title: ({ name }) => `Save the changes to ${name}?`,
    button: () => "Save changes",
    running: "Saving...",
    tone: "neutral",
  },
  apply: plainVerb({ verb: "Apply", running: "Applying", tone: "neutral" }),
  publish: plainVerb({ verb: "Publish", running: "Publishing", tone: "neutral" }),
  send: plainVerb({ verb: "Send", running: "Sending", tone: "neutral" }),
  /** A request that deletes data or changes it for good. */
  sendDestructive: plainVerb({ verb: "Send", running: "Sending", tone: "danger" }),
  move: plainVerb({ verb: "Move", running: "Moving", tone: "neutral" }),
  run: plainVerb({ verb: "Run", running: "Starting", tone: "neutral" }),
} as const satisfies Record<string, ActionWording>;

/** An action `confirmAction` can ask about. */
export type ConfirmActionName = keyof typeof CONFIRM_ACTIONS;

interface ConfirmSubject {
  /** The name the reader knows it by: "Payments team", or "3 incidents" for many. */
  name: string;
  /**
   * More than one sentence can hold: a list of what goes with it. Shown under
   * the sentence.
   */
  details?: ReactNode;
  /**
   * The reader must type `name` before the button works. Only for what takes
   * a lot with it (a system with its history, a plugin with its data). Never
   * ask for the name on the page as well.
   */
  typeToConfirm?: boolean;
  /**
   * The work itself. With it the dialog stays open while it runs ("Deleting..."
   * with a spinner), closes when it is done, and shows the reason in place when
   * it fails, so the reader can try again. Leave the failure toast off the
   * mutation then. Without it the dialog closes at once and the caller acts on
   * the resolved `true`.
   */
  run?: () => Promise<unknown>;
}

/** What {@link ConfirmHelpers.confirmDelete} needs to know. */
export interface ConfirmDeleteOptions extends ConfirmSubject {
  /** What kind of thing it is, in lower case: "team", "health check". On the button: "Delete team". */
  type: string;
  /**
   * One sentence on what is lost with it: "Its members keep their own access."
   * "This cannot be undone." is added.
   */
  loses: string;
}

/** What {@link ConfirmHelpers.confirmAction} needs to know. */
export interface ConfirmActionOptions extends ConfirmSubject {
  /** From the fixed list {@link CONFIRM_ACTIONS}; it decides title, button and color. */
  action: ConfirmActionName;
  /** What kind of thing it is, in lower case: "token". On the button: "Revoke token". */
  type?: string;
  /** One sentence on what happens: "Scripts that use it stop working at once." */
  effect: string;
}

/** The finished wording of one question. */
export interface ConfirmWording {
  title: string;
  sentence: string;
  button: string;
  running: string;
  tone: ActionWording["tone"];
  /** Set when staying is the main answer: the text of that button. */
  stay?: string;
}

function asSentence({ text }: { text: string }): string {
  const trimmed = text.trim();
  return /[!.?]$/.test(trimmed) ? trimmed : `${trimmed}.`;
}

/** "Delete Payments team?" / what is lost + "This cannot be undone." / "Delete team". */
export function deleteWording({
  type,
  name,
  loses,
}: Pick<ConfirmDeleteOptions, "type" | "name" | "loses">): ConfirmWording {
  return {
    title: DELETE_WORDING.title({ name }),
    sentence: `${asSentence({ text: loses })} This cannot be undone.`,
    button: DELETE_WORDING.button({ type }),
    running: DELETE_WORDING.running,
    tone: DELETE_WORDING.tone,
  };
}

/** "Revoke CI token?" / what happens / "Revoke token". */
export function actionWording({
  action,
  type,
  name,
  effect,
}: Pick<ConfirmActionOptions, "action" | "type" | "name" | "effect">): ConfirmWording {
  const wording: ActionWording = CONFIRM_ACTIONS[action];
  return {
    title: wording.title({ name }),
    sentence: asSentence({ text: effect }),
    button: wording.button({ type }),
    running: wording.running,
    tone: wording.tone,
    ...(wording.stay === undefined ? {} : { stay: wording.stay }),
  };
}
