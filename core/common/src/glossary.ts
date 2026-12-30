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
  { use: "Needs attention, Logs, metrics and traces, or Possible anomalies", not: ["signal"] },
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
  { use: "Network access", not: ["egress"] },
  { use: "Files a script can see", not: ["confinement"] },
  { use: "Search statistics", not: ["findability"] },
  { use: "Usage reports", not: ["usage reporting"] },
  { use: "Run", not: ["execution"] },
  { use: "links", not: ["hotlink"] },
  // States
  { use: "STATUS_WORD (Up, Down) or RESULT_VERDICT_WORD (Passed, Failed)", not: ["healthy", "unhealthy"] },
  { use: "RESULT_VERDICT_WORD.transportFailure (Could not complete)", not: ["transport failure"] },
  { use: "On and off, keeps failing, keeps coming back", not: ["flap", "flapped", "flapping"] },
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

/**
 * What to say about a value outside its limits: "Enter a number from 0 to
 * 100.", "Enter 1 second or more.", "Enter 90 days or less." The bounds are
 * already written for people ("5", "1 minute"); `unit` follows a number
 * ("%", "MB"). `undefined` when there is no limit to name.
 */
export function rangeMessage({
  min,
  max,
  unit = "",
  thing = "a number",
}: {
  min?: string;
  max?: string;
  unit?: string;
  /** What is entered: "a number" or "a time". */
  thing?: string;
}): string | undefined {
  const suffix = unit === "" ? "" : unit === "%" ? "%" : ` ${unit}`;
  if (min !== undefined && max !== undefined) {
    return `Enter ${thing} from ${min} to ${max}${suffix}.`;
  }
  if (min !== undefined) return `Enter ${min}${suffix} or more.`;
  if (max !== undefined) return `Enter ${max}${suffix} or less.`;
  return undefined;
}

/** A first word that keeps its capital inside a sentence: an acronym or a mixed-case name. */
const KEEPS_CASE = /^.+[A-Z0-9]/;

/** Product names that stay capitalized inside a sentence. */
const PROPER_NAMES = new Set([
  "Backstage", "Bitbucket", "Checkstack", "Discord", "Docker", "Git", "Google", "Gotify",
  "Grafana", "Jenkins", "Jira", "Kubernetes", "Mattermost", "Microsoft", "Postgres",
  "Prometheus", "Pushover", "Redis", "Slack", "Steam", "Teams", "Telegram", "Twilio", "Webex",
]);

/** Text as it reads after a colon or inside a sentence: "Bot token" -> "bot token", "URL" stays. */
export function midSentence({ text }: { text: string }): string {
  const trimmed = text.trim();
  const first = trimmed.split(/[\s,.]/)[0] ?? "";
  if (KEEPS_CASE.test(first) || PROPER_NAMES.has(first)) return trimmed;
  return trimmed.charAt(0).toLowerCase() + trimmed.slice(1);
}

/**
 * A single sentence without its full stop, for a link or a line of several
 * problems. Text of more than one sentence stays as it is.
 */
export function withoutFullStop({ text }: { text: string }): string {
  return /[.!?]\s/.test(text) ? text : text.replace(/\.$/, "");
}

/**
 * A problem with the place it is in, as one line: "Step 2, URL: enter a full
 * URL". Without a place the message stands alone, unchanged.
 */
export function issueText({ place, message }: { place?: string; message: string }): string {
  if (!place) return message;
  return `${place}: ${withoutFullStop({ text: midSentence({ text: message }) })}`;
}

/** A thing that starts with its own article or pronoun needs no "the". */
const HAS_FIRST_WORD =
  /^(?:the|this|that|these|those|a|an|all|some|more|your|its|their|what|who|where|whether)\s/i;

/** The `resource` of a list as a thing: "jobs" -> "the jobs"; "your teams" stays. */
export function resourceThing({ resource }: { resource: string }): string {
  return HAS_FIRST_WORD.test(resource) ? resource : `the ${resource}`;
}

/** What to say when something could not be loaded: "Could not load the jobs." */
export function loadErrorText({ thing }: { thing: string }): string {
  return `Could not load ${thing}.`;
}

/** What every page says about a thing that no team owns. Never write your own words for it. */
export const NO_TEAM_LABEL = "No owning team";

/** The one line under "Owning team" while the section of an editor is closed. */
export function owningTeamSummary({
  teamId,
  required = false,
}: {
  teamId: string | null | undefined;
  /** This person has to choose a team before they can save. */
  required?: boolean;
}): string {
  if (teamId) return "Owned by the selected team";
  return required ? "Not chosen yet" : NO_TEAM_LABEL;
}

/** What a saved change to something that exists says. */
export const CHANGES_SAVED = "Changes saved.";

/** What can have happened to one thing, for {@link doneText}. */
export type DoneVerb =
  | "added"
  | "completed"
  | "created"
  | "deleted"
  | "disabled"
  | "disconnected"
  | "enabled"
  | "removed"
  | "replaced"
  | "resolved"
  | "revoked"
  | "uninstalled";

/**
 * What to say when something is done: "Team created." Write the thing as it is
 * shown: its kind with a capital letter, or its name ("checkout-api created.").
 * A saved change says {@link CHANGES_SAVED}.
 */
export function doneText({ thing, done }: { thing: string; done: DoneVerb }): string {
  return `${thing} ${done}.`;
}

/**
 * The title of an editor page: the name of the thing it edits, and "New
 * schedule" while there is none yet. The breadcrumb already says what kind of
 * thing it is, so the title never says "Edit". Without a name (still loading,
 * failed to load) it is the kind.
 */
export function editorTitle({
  kind,
  mode,
  name,
}: {
  /** The thing in lowercase: "on-call schedule". */
  kind: string;
  mode: "create" | "edit";
  /** The saved name of the thing. */
  name?: string | null;
}): string {
  if (mode === "create") return `New ${kind}`;
  return name?.trim() || kind.charAt(0).toUpperCase() + kind.slice(1);
}
