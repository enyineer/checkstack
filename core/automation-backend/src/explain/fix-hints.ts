/**
 * Turn a raw step error into a plain reason plus a suggested next step.
 * Pattern based on purpose: the messages come from many plugins, and an
 * unrecognized one falls back to showing the error as-is.
 */

export interface FixHint {
  reason: string;
  suggestion: string;
}

interface Rule {
  pattern: RegExp;
  hint: FixHint;
}

const RULES: readonly Rule[] = [
  {
    pattern: /is not permitted to run|missing access rule|service account.*(not|no)/i,
    hint: {
      reason: "The service account this automation runs as is not allowed to do this.",
      suggestion:
        "Give the service account a role that allows it (Settings > Teams and access), or run the automation as another service account.",
    },
  },
  {
    pattern: /no service account|runAs.*assigned|assign one before/i,
    hint: {
      reason: "The automation has no service account to run as.",
      suggestion: "Pick one under \"Runs as\" in the automation and save.",
    },
  },
  {
    pattern: /Failed to render config|template|unexpected token|unknown (filter|variable)|undefined variable/i,
    hint: {
      reason: "The step uses a value that was not there.",
      suggestion:
        "Open the step and pick its values again. \"Details\" on this page shows the data the run started with.",
    },
  },
  {
    pattern: /Config validation failed|invalid input|expected .* received|required/i,
    hint: {
      reason: "A setting of the step is empty or not of the right kind.",
      suggestion:
        "Open the step and fill it in. Often a value the step takes from the trigger was empty.",
    },
  },
  {
    pattern: /\b(401|403)\b|unauthori[sz]ed|forbidden|permission denied|access denied/i,
    hint: {
      reason: "The other app did not accept the sign-in.",
      suggestion:
        "Open the connection, enter its credentials again and test it. The account behind it may also lack a permission.",
    },
  },
  {
    pattern: /\b404\b|not found|no longer exists/i,
    hint: {
      reason: "What the step points at does not exist, or no longer exists.",
      suggestion:
        "Open the step and check what it points at.",
    },
  },
  {
    pattern: /\b429\b|rate.?limit|too many requests/i,
    hint: {
      reason: "The other app got too many requests.",
      suggestion:
        "Try again later, or let the automation run less often.",
    },
  },
  {
    pattern: /timeout|timed out|ETIMEDOUT|aborted/i,
    hint: {
      reason: "The other app did not answer in time.",
      suggestion:
        "Check that Checkstack can reach it, then try again. If the step is not important, let the run go on when it fails.",
    },
  },
  {
    pattern: /ECONNREFUSED|ENOTFOUND|EAI_AGAIN|unreachable|getaddrinfo|connection refused/i,
    hint: {
      reason: "Checkstack could not connect to the other app.",
      suggestion: "Check the address and the network, then test the connection.",
    },
  },
  {
    pattern: /connection .*(not found|missing|deleted)|no connection/i,
    hint: {
      reason: "The connection the step uses is missing.",
      suggestion: "Pick another connection in the step, or add one under Settings > Integrations.",
    },
  },
  {
    pattern: /Unknown action|not registered/i,
    hint: {
      reason: "The step uses an action that is no longer installed.",
      suggestion: "Delete the step and add the action again, or install the plugin again that brings it.",
    },
  },
];

/** A hint for an error message, or `undefined` when nothing matches. */
export function suggestFix({ error }: { error: string }): FixHint | undefined {
  return RULES.find((rule) => rule.pattern.test(error))?.hint;
}
