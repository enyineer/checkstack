/**
 * Pure logic for the display-name case guard: backend-registered labels
 * (`displayName`, `label`, `title`, chart labels) are sentence case
 * ("Create incident", "Avg response time"), per `ia-placement.md` rule 4.
 */

/** Proper nouns that stay capitalised when they are not the first word. */
export const PROPER_NOUNS: ReadonlySet<string> = new Set([
  "Checkstack",
  "Git",
  "GitOps",
  "GitHub",
  "GitLab",
  "Jira",
  "Jenkins",
  "Redis",
  "Minecraft",
  "Slack",
  "Teams",
  "Microsoft",
  "Webex",
  "Discord",
  "Telegram",
  "Gotify",
  "Pushover",
  "Backstage",
  "Postgres",
  "PostgreSQL",
  "Docker",
  "Kubernetes",
  "Prometheus",
  "Windows",
  "Linux",
  "OpenTelemetry",
  "Valve",
  "Source",
  "Steam",
  "Atlassian",
  "Google",
  "Okta",
  "Cloudflare",
  "Grafana",
]);

const LABEL_PATTERN =
  /(?:\b(?:displayName|label|title)|"x-chart-label")\s*(?:\??:|=)\s*"([A-Z][A-Za-z0-9]*(?: [A-Za-z0-9()/&.,+-]+)+)"/g;

/** One `key: "English default"` entry of a `defineMessages` call. */
const MESSAGE_PATTERN =
  /\b[A-Za-z_$][\w$]*\s*:\s*"([A-Z][A-Za-z0-9]*(?: [A-Za-z0-9()/&.,+-]+)+)"/g;

/**
 * The argument text of every `defineMessages(...)` call in `source`. Scans to
 * the matching close paren, skipping double-quoted strings.
 */
function defineMessagesBodies({ source }: { source: string }): string[] {
  const bodies: string[] = [];
  let from = 0;
  for (;;) {
    const start = source.indexOf("defineMessages(", from);
    if (start === -1) return bodies;
    let depth = 0;
    let inString = false;
    let end = source.length;
    for (let index = start + "defineMessages".length; index < source.length; index++) {
      const char = source.charAt(index);
      if (inString) {
        if (char === "\\") index++;
        else if (char === '"') inString = false;
        continue;
      }
      if (char === '"') inString = true;
      else if (char === "(") depth++;
      else if (char === ")" && --depth === 0) {
        end = index;
        break;
      }
    }
    bodies.push(source.slice(start, end));
    from = end;
  }
}

/**
 * The labels in `source` that are not sentence case: `displayName` / `label` /
 * `title` strings and the English defaults of `defineMessages(...)` entries
 * (a `MessageRef` default is a label too).
 */
export function findTitleCaseLabels({ source }: { source: string }): string[] {
  const found: string[] = [];
  for (const match of source.matchAll(LABEL_PATTERN)) {
    const label = match[1] ?? "";
    if (toSentenceCase({ label }) !== label) found.push(label);
  }
  for (const body of defineMessagesBodies({ source })) {
    for (const match of body.matchAll(MESSAGE_PATTERN)) {
      const label = match[1] ?? "";
      if (toSentenceCase({ label }) !== label) found.push(label);
    }
  }
  return found;
}

/** Lower-case every word after the first unless it is an acronym, camelCase or a proper noun. */
export function toSentenceCase({ label }: { label: string }): string {
  const [first = "", ...rest] = label.split(" ");
  const words = rest.map((word) => {
    const core = trimNonAlphanumeric({ word });
    if (core === "" || PROPER_NOUNS.has(core)) return word;
    if (/[A-Z]/.test(core.slice(1))) return word;
    if (core.length > 1 && core === core.toUpperCase()) return word;
    const index = word.indexOf(core);
    return word.slice(0, index) + core.charAt(0).toLowerCase() + word.slice(index + 1);
  });
  return [first, ...words].join(" ");
}

function isAlphanumeric(char: string): boolean {
  return /[A-Za-z0-9]/.test(char);
}

/**
 * `word` without leading and trailing non-alphanumeric characters, in linear
 * time (`/^[^A-Za-z0-9]+|[^A-Za-z0-9]+$/g` rescans every inner run).
 */
function trimNonAlphanumeric({ word }: { word: string }): string {
  let start = 0;
  let end = word.length;
  while (start < end && !isAlphanumeric(word.charAt(start))) start++;
  while (end > start && !isAlphanumeric(word.charAt(end - 1))) end--;
  return word.slice(start, end);
}
