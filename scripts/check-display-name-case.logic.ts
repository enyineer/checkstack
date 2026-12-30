/**
 * Pure logic for the display-name case guard: backend-registered labels
 * (`displayName`, `label`, `title`, chart labels) are sentence case
 * ("Create incident", "Avg response time"), per `ia-placement.md` rule 4.
 */

/** Proper nouns that stay capitalized when they are not the first word. */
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
  "Twilio",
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
  "Enterprise",
  "Markdown",
  // Browsers the browser check records from and drives.
  "Chrome",
  "Chromium",
  "Playwright",
  // A language name ("Whisper base, English only").
  "English",
  "German",
  // Regions ("North America and Japan (u-law)").
  "North",
  "America",
  "Japan",
  "Europe",
  "I",
]);

/**
 * Page names that keep their capital inside button and link text ("Go to
 * Systems", "Hide from your Home"): they name a place in the navigation.
 */
export const PAGE_NAMES: ReadonlySet<string> = new Set([
  "Home",
  "Systems",
  "Incidents",
  "Signals",
  "Artifacts",
  "Applications",
  "Analyze",
]);

/** A short JSX text node: `>Add Group<` or `>Back to All History {count}<`. */
const JSX_TEXT_PATTERN =
  />\s*([A-Z][A-Za-z0-9]*(?: [A-Za-z0-9()&]+){1,5})\s*(?:\{[^}]*\}\s*)?</g;

/**
 * Title Case text in JSX: button labels, headings and links written inline
 * ("Add Group", "Loaded Plugins"), which the label scan above cannot see.
 * Page names stay capitalized (UX critic L1).
 */
export function findTitleCaseJsxText({ source }: { source: string }): string[] {
  const found: string[] = [];
  for (const match of source.matchAll(JSX_TEXT_PATTERN)) {
    const text = (match[1] ?? "").trim();
    const sentence = toSentenceCase({ label: text, keep: PAGE_NAMES });
    if (sentence !== text) found.push(text);
  }
  return found;
}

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
export function toSentenceCase({
  label,
  keep,
}: {
  label: string;
  /** Extra words that keep their capital (page names in JSX text). */
  keep?: ReadonlySet<string>;
}): string {
  const [first = "", ...rest] = label.split(" ");
  const words = rest.map((word, position) => {
    // The first word of a next sentence ("Off by default. Who searched ...").
    const before = position === 0 ? first : (rest[position - 1] ?? "");
    if (/[.!?]$/.test(before)) return word;
    const core = trimNonAlphanumeric({ word });
    if (core === "" || PROPER_NOUNS.has(core) || keep?.has(core)) return word;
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
