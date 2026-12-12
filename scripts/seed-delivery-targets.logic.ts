/**
 * Pure logic for the seed delivery-target guard
 * (`seed-delivery-targets.test.ts`).
 *
 * Screenshot seeds and e2e fixtures configure notification DELIVERY endpoints
 * (webhook URLs, Slack/Discord webhooks, SMTP hosts, sender addresses). The
 * seeds run inside a real backend that CAN deliver, so a fake endpoint whose
 * name resolves sends a request off the machine. That actually happened: a
 * capture run resolved `alerts.acme.example`. Every delivery target must use a
 * host that can never resolve or leave the machine: the reserved `.invalid`
 * TLD (RFC 6761), `localhost`, or `127.0.0.1`.
 *
 * Only delivery keys are checked. Display-only URLs (markdown links in seeded
 * incident text, a catalog custom-field value) are never contacted, so they
 * are out of scope and must not be flagged.
 */

export interface UnsafeDeliveryTarget {
  file: string;
  line: number;
  key: string;
  host: string;
  text: string;
}

/**
 * Keys that name an endpoint a notification delivery actually contacts. Kept
 * to delivery vocabulary on purpose: a generic `host`/`url` is also a
 * health-check probe (never run by the seed) or a display link, so matching it
 * would flag documentation.
 */
const DELIVERY_KEY =
  /(webhook|smtp|slack|discord|deliver|notify|hookUrl|hook_url|fromAddress|toAddress)/i;

/** A quoted string literal; group 1 is its contents. */
const STRING_LITERAL = /["'`]([^"'`]*)["'`]/g;

/** Whether a character can be part of an identifier key. */
function isWordChar({ ch }: { ch: string }): boolean {
  return /[\w$]/.test(ch);
}

/**
 * The identifier key immediately before a string literal (as in
 * `webhookUrl: "..."` or `"webhookUrl": "..."`), or undefined when the
 * literal is not a property value.
 */
function keyBefore({ before }: { before: string }): string | undefined {
  let text = before.trimEnd();
  const quote = text.at(-1);
  if (quote === '"' || quote === "'" || quote === "`") {
    text = text.slice(0, -1).trimEnd();
  }
  const separator = Math.max(text.lastIndexOf(":"), text.lastIndexOf("="));
  if (separator === -1) return undefined;
  if (text.slice(separator + 1).trim() !== "") return undefined;
  let key = text.slice(0, separator).trimEnd();
  const first = key.at(0);
  if (first === '"' || first === "'" || first === "`") key = key.slice(1);
  const last = key.at(-1);
  if (last === '"' || last === "'" || last === "`") key = key.slice(0, -1);
  let start = key.length;
  while (start > 0 && isWordChar({ ch: key[start - 1] ?? "" })) start -= 1;
  const name = key.slice(start);
  return name === "" ? undefined : name;
}

/** A key that names a host directly, so a bare value is a host, not an id. */
const HOST_KEY = /(url|host|hostname|address|endpoint|server|target)$/i;

/** Hosts that can never leave the machine. */
export function isSafeHost({ host }: { host: string }): boolean {
  const normalized = host.toLowerCase().replace(/\.$/, "");
  if (normalized === "localhost" || normalized === "127.0.0.1") return true;
  return normalized.endsWith(".invalid");
}

/**
 * The hostname a delivery value points at, or undefined when the value is not
 * a host at all (a path, a mode such as `instant`, an empty string). Handles
 * URLs, bare `host:port` pairs and email addresses.
 */
export function hostOf({ value }: { value: string }): string | undefined {
  const trimmed = value.trim();
  if (trimmed === "" || trimmed.startsWith("/") || trimmed.startsWith("#")) {
    return undefined;
  }
  if (/^[a-z][a-z0-9+.-]*:\/\//i.test(trimmed)) {
    try {
      return new URL(trimmed).hostname || undefined;
    } catch {
      return undefined;
    }
  }
  const afterAt = trimmed.includes("@")
    ? trimmed.slice(trimmed.lastIndexOf("@") + 1)
    : trimmed;
  const withoutPort = afterAt.replace(/:\d+$/, "");
  if (/\s/.test(withoutPort) || !/^[A-Za-z0-9.-]+$/.test(withoutPort)) {
    return undefined;
  }
  // A delivery host is a dotted name (or loopback); a single label such as a
  // delivery mode (`instant`) is not a host.
  if (withoutPort === "localhost" || withoutPort.includes(".")) {
    return withoutPort;
  }
  return undefined;
}

/** Scan one seed/fixture source file for delivery targets that can resolve. */
export function findUnsafeDeliveryTargets({
  file,
  source,
}: {
  file: string;
  source: string;
}): UnsafeDeliveryTarget[] {
  const findings: UnsafeDeliveryTarget[] = [];
  const lines = source.split("\n");
  for (const [index, line] of lines.entries()) {
    for (const match of line.matchAll(STRING_LITERAL)) {
      const value = match[1];
      const start = match.index;
      if (value === undefined || start === undefined) continue;
      const key = keyBefore({ before: line.slice(0, start) });
      if (!key || !DELIVERY_KEY.test(key)) continue;
      // A delivery target is a URL, an email address, or a bare host under a
      // host-shaped key. A bare dotted value under `slack`/`discord`/`webhook`
      // is a strategy id (`notification-slack.slack`), not a host.
      const trimmed = value.trim();
      const isUrl = /^[a-z][a-z0-9+.-]*:\/\//i.test(trimmed);
      const isEmail = trimmed.includes("@");
      if (!isUrl && !isEmail && !HOST_KEY.test(key)) continue;
      const host = hostOf({ value });
      if (!host || isSafeHost({ host })) continue;
      findings.push({ file, line: index + 1, key, host, text: line.trim() });
    }
  }
  return findings;
}
