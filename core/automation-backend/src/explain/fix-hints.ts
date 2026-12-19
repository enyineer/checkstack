/**
 * Turn a raw step error into a plain reason plus a suggested next step.
 * Pattern based on purpose: the messages come from many plugins, and an
 * unrecognised one falls back to showing the error as-is.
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
        "Give the service account's role the access rule named in the error (Settings > Teams and access), or run the automation as a different service account.",
    },
  },
  {
    pattern: /no service account|runAs.*assigned|assign one before/i,
    hint: {
      reason: "The automation has no service account to run as.",
      suggestion: "Pick a service account in the automation's Run as field and save.",
    },
  },
  {
    pattern: /Failed to render config|template|unexpected token|unknown (filter|variable)|undefined variable/i,
    hint: {
      reason: "A {{ }} template in the step could not be filled in.",
      suggestion:
        "Open the step and check the variables it uses exist at this point (use the fx picker). The run page shows the data the trigger really carried.",
    },
  },
  {
    pattern: /Config validation failed|invalid input|expected .* received|required/i,
    hint: {
      reason: "The step's settings are incomplete or have the wrong type after the templates were filled in.",
      suggestion:
        "Open the step and fill the missing or mistyped field. A template that renders to empty text is the usual cause.",
    },
  },
  {
    pattern: /\b(401|403)\b|unauthori[sz]ed|forbidden|permission denied|access denied/i,
    hint: {
      reason: "The other system refused the credentials.",
      suggestion:
        "Re-check the connection's credentials and the permissions of the account behind it, then test the connection.",
    },
  },
  {
    pattern: /\b404\b|not found/i,
    hint: {
      reason: "The thing the step points at does not exist (any more).",
      suggestion:
        "Check the id, key or URL the step uses. If it comes from the trigger, look at the payload on this page.",
    },
  },
  {
    pattern: /\b429\b|rate.?limit|too many requests/i,
    hint: {
      reason: "The other system is rate limiting requests.",
      suggestion:
        "Retry later, or reduce how often this automation fires (concurrency mode, a window on the trigger).",
    },
  },
  {
    pattern: /timeout|timed out|ETIMEDOUT|aborted/i,
    hint: {
      reason: "The other system did not answer in time.",
      suggestion:
        "Check the target is reachable from this platform and retry. Consider setting continue on error if the step is optional.",
    },
  },
  {
    pattern: /ECONNREFUSED|ENOTFOUND|EAI_AGAIN|unreachable|getaddrinfo|connection refused/i,
    hint: {
      reason: "The platform could not connect to the target.",
      suggestion: "Check the host name, port and network access, then test the connection.",
    },
  },
  {
    pattern: /connection .*(not found|missing|deleted)|no connection/i,
    hint: {
      reason: "The connection the step uses is missing.",
      suggestion: "Pick an existing connection in the step, or create one under Settings > Integrations.",
    },
  },
  {
    pattern: /Unknown action|not registered/i,
    hint: {
      reason: "The step uses an action that is no longer installed.",
      suggestion: "Delete the step and add the action again, or reinstall the plugin that provides it.",
    },
  },
];

/** A hint for an error message, or `undefined` when nothing matches. */
export function suggestFix({ error }: { error: string }): FixHint | undefined {
  return RULES.find((rule) => rule.pattern.test(error))?.hint;
}
