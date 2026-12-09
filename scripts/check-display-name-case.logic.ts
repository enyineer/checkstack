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

/** The labels in `source` that are not sentence case. */
export function findTitleCaseLabels({ source }: { source: string }): string[] {
  const found: string[] = [];
  for (const match of source.matchAll(LABEL_PATTERN)) {
    const label = match[1] ?? "";
    if (toSentenceCase({ label }) !== label) found.push(label);
  }
  return found;
}

/** Lower-case every word after the first unless it is an acronym, camelCase or a proper noun. */
export function toSentenceCase({ label }: { label: string }): string {
  const [first = "", ...rest] = label.split(" ");
  const words = rest.map((word) => {
    const core = word.replaceAll(/^[^A-Za-z0-9]+|[^A-Za-z0-9]+$/g, "");
    if (core === "" || PROPER_NOUNS.has(core)) return word;
    if (/[A-Z]/.test(core.slice(1))) return word;
    if (core.length > 1 && core === core.toUpperCase()) return word;
    const index = word.indexOf(core);
    return word.slice(0, index) + core.charAt(0).toLowerCase() + word.slice(index + 1);
  });
  return [first, ...words].join(" ");
}
