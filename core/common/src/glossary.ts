/**
 * The words people read, as code: one word for one thing.
 *
 * Ids, route paths, API fields, stored values and event names keep their old
 * names; this is only about labels, titles, help texts, messages and the names
 * of AI tools. `scripts/ui-glossary.test.ts` reads all of them and fails on a
 * word that is listed here as forbidden.
 *
 * The words for health and for one run live in `STATUS_WORD` and
 * `RESULT_VERDICT_WORD`.
 */
export interface GlossaryEntry {
  /** The word to use. */
  use: string;
  /**
   * What not to write. Whole words, upper and lower case, with or without a
   * plural "s". Only words that are never right on a screen belong here.
   */
  not: readonly string[];
  /** When the forbidden word IS right, in words. The guard lists each place. */
  except?: string;
}

export const GLOSSARY = [
  // Things
  { use: "Needs attention, Logs and metrics, or Possible anomalies", not: ["signal"] },
  { use: "Check item", not: ["collector"] },
  {
    use: "Check type, Sign-in method or Delivery channel",
    not: ["strategy", "strategies"],
  },
  { use: "Result, or Things it created", not: ["artifact"] },
  { use: "If it is already running", not: ["concurrency mode"] },
  { use: "Possible", not: ["suspicious", "early signal"] },
  { use: "Usually", not: ["baseline", "sigma"] },
  { use: "Values per minute", not: ["datapoint", "data point"] },
  { use: "Allowed downtime, Downtime left", not: ["error budget"] },
  { use: "Using it 2.7 times too fast", not: ["burn rate"] },
  { use: "SLO missed, Losing time now", not: ["breach", "breached", "breaches", "breaching"] },
  { use: "On-call alert", not: ["on-call page"] },
  { use: "Sync with other tools", not: ["paging sync"] },
  { use: "Escalation policies", not: ["policys"] },
  { use: "No longer in Git, No longer in Backstage", not: ["orphan", "orphaned"] },
  { use: "GitOps file reference", not: ["kind registry"] },
  { use: "Storage option", not: ["size class", "size classes", "storage adapter"] },
  { use: "Where secrets are kept", not: ["secret backend"] },
  { use: "Waiting jobs", not: ["queue lag"] },
  {
    use: "Server",
    not: ["instance", "pod", "replica"],
    except: "The product of somebody else calls its own thing an instance, or a pod in Kubernetes.",
  },
  { use: "Expires in", not: ["ttl"] },
  { use: "Search and navigation statistics", not: ["findability"] },
  { use: "Usage reports", not: ["usage reporting"] },
  { use: "Run", not: ["execution"] },
  { use: "links", not: ["hotlink"] },
  // States
  { use: "RESULT_VERDICT_WORD.transportFailure (Could not complete)", not: ["transport failure"] },
  { use: "Being handled, Alex is handling it", not: ["acked", "acknowledgement", "acknowledgment"] },
  // Actions
  { use: "Remind me later", not: ["snooze", "snoozed"] },
  { use: "Ignore, Ignored", not: ["suppress", "suppressed"] },
  { use: "Stop handling it", not: ["unacknowledge"] },
  { use: "Sign in, Sign out", not: ["log in", "login", "log out", "logout"] },
  { use: "a plain sentence: Changes saved.", not: ["successfully"] },
  // Settings and access
  { use: "Owning team", not: ["owner team"] },
  { use: "permission, What this role allows", not: ["access rule", "capability", "capabilities"] },
  { use: "API token", not: ["personal access token"] },
  // Never on a screen
  {
    use: "the kind of thing it is: system, team, dashboard",
    not: ["resource", "object", "entity", "entities"],
    except: "Data written as an object, or a word of another product (a Backstage entity).",
  },
  {
    use: "content, or what the thing contains",
    not: ["payload", "schema"],
    except: "The page is about writing code or an API (a webhook payload, a JSON schema).",
  },
  { use: "the word of the reader; leave it out where you can", not: ["namespace"], except: "Kubernetes." },
] as const satisfies readonly GlossaryEntry[];

const escaped = (text: string): string => text.replaceAll(/[$()*+.?[\\\]^{|}]/g, String.raw`\$&`);

const PATTERNS = GLOSSARY.flatMap((entry) =>
  entry.not.map((word) => ({
    use: entry.use,
    word,
    pattern: new RegExp(String.raw`(?<![\w./-])${escaped(word)}s?(?![\w/-]|\.\w)`, "i"),
  })),
);

/** The forbidden words in a text, each with the word to use. */
export function forbiddenWordsIn({
  text,
}: {
  text: string;
}): Array<{ word: string; use: string }> {
  return PATTERNS.filter(({ pattern }) => pattern.test(text)).map(({ word, use }) => ({
    word,
    use,
  }));
}

// ─── Sentences that repeat ─────────────────────────────────────────────────

/** "an SLO", "an hour", "a user", "a URL": by sound, not by letter. */
function articleFor({ noun }: { noun: string }): "a" | "an" {
  const [first = ""] = noun.split(/[\s-]/);
  if (/^[A-Z]{2,}s?$/.test(first)) return /^[AEFHILMNORSX]/.test(first) ? "an" : "a";
  if (/^(hour|honest)/i.test(first)) return "an";
  if (/^(uni|use|usa|usu|euro|one)/i.test(first)) return "a";
  return /^[aeiou]/i.test(first) ? "an" : "a";
}

/**
 * What to say about an empty required field: "Enter a name." or "Choose a
 * system." Name one thing in the singular and leave the article out. A field
 * that takes several, or has no singular, brings its own first word: "at least
 * one system", "the first name".
 */
export function requiredMessage({
  field,
  verb = "enter",
}: {
  field: string;
  verb?: "enter" | "choose";
}): string {
  const noun = /^(a|an|the|at|one|your|some)\s/i.test(field)
    ? field
    : `${articleFor({ noun: field })} ${field}`;
  return `${verb === "enter" ? "Enter" : "Choose"} ${noun}.`;
}

/** A thing that starts with its own article or pronoun needs no "the". */
const HAS_FIRST_WORD =
  /^(?:the|this|that|these|those|a|an|all|your|its|their|what|who)\s/i;

/** The `resource` of a list as a thing: "jobs" -> "the jobs"; "your teams" stays. */
export function resourceThing({ resource }: { resource: string }): string {
  return HAS_FIRST_WORD.test(resource) ? resource : `the ${resource}`;
}

/** What to say when something could not be loaded: "Could not load the jobs." */
export function loadErrorText({ thing }: { thing: string }): string {
  return `Could not load ${thing}.`;
}
