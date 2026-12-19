import { domainToASCII } from "node:url";
import { z } from "zod";

/**
 * RDAP (RFC 7480-7483) plumbing: the IANA bootstrap lookup and the parse of a
 * domain object. Pure functions plus two schemas, so the whole thing is
 * testable from fixtures without a network.
 */

/** IANA's bootstrap registry for domain names (RFC 9224). */
export const IANA_BOOTSTRAP_URL = "https://data.iana.org/rdap/dns.json";

// ---------------------------------------------------------------------------
// Bootstrap
// ---------------------------------------------------------------------------

export const bootstrapSchema = z.object({
  services: z.array(z.tuple([z.array(z.string()), z.array(z.string())])),
});

/** TLD (lowercase, no dot) -> RDAP base URLs, https first. */
export type BootstrapIndex = Record<string, string[]>;

export function indexBootstrap({
  bootstrap,
}: {
  bootstrap: z.infer<typeof bootstrapSchema>;
}): BootstrapIndex {
  const index: BootstrapIndex = {};
  for (const [tlds, urls] of bootstrap.services) {
    const ordered = [
      ...urls.filter((url) => url.startsWith("https://")),
      ...urls.filter((url) => !url.startsWith("https://")),
    ];
    for (const tld of tlds) index[tld.toLowerCase()] = ordered;
  }
  return index;
}

/**
 * The RDAP base URL for a domain: the longest matching label suffix in the
 * bootstrap (so a multi-label entry such as `co.uk` would win over `uk`).
 */
export function findRdapBaseUrl({
  index,
  domain,
}: {
  index: BootstrapIndex;
  domain: string;
}): string | undefined {
  const labels = domain.toLowerCase().split(".");
  // Most specific proper suffix first (`co.uk` before `uk`); a bare TLD
  // (`com`) is looked up as itself.
  for (let start = labels.length > 1 ? 1 : 0; start < labels.length; start++) {
    const urls = index[labels.slice(start).join(".")];
    if (urls && urls.length > 0) return urls[0];
  }
  return undefined;
}

/** `https://rdap.example/` + `domain/example.com` without a doubled slash. */
export function rdapDomainUrl({
  baseUrl,
  domain,
}: {
  baseUrl: string;
  domain: string;
}): string {
  const base = baseUrl.endsWith("/") ? baseUrl : `${baseUrl}/`;
  return `${base}domain/${encodeURIComponent(domain)}`;
}

/**
 * Normalize user input to the ASCII (punycode) name RDAP wants. Returns
 * `undefined` for input that is not a plausible domain name.
 */
export function normalizeDomain({ input }: { input: string }): string | undefined {
  const trimmed = input.trim().replace(/\.$/, "").toLowerCase();
  if (trimmed === "" || trimmed.length > 253) return undefined;
  const ascii = domainToASCII(trimmed);
  if (ascii === "") return undefined;
  if (!/^[a-z0-9-]+(\.[a-z0-9-]+)+$/.test(ascii)) return undefined;
  return ascii;
}

// ---------------------------------------------------------------------------
// Domain object
// ---------------------------------------------------------------------------

const eventSchema = z.object({
  eventAction: z.string(),
  eventDate: z.string(),
});

// vCard: ["vcard", [["fn", {}, "text", "Registrar Name"], ...]]
const vcardSchema = z.tuple([z.string(), z.array(z.array(z.unknown()))]);

const entitySchema = z.object({
  roles: z.array(z.string()).optional(),
  vcardArray: vcardSchema.optional(),
  publicIds: z.array(z.object({ type: z.string(), identifier: z.string() })).optional(),
});

export const rdapDomainSchema = z.object({
  events: z.array(eventSchema).optional(),
  status: z.array(z.string()).optional(),
  nameservers: z.array(z.object({ ldhName: z.string().optional() })).optional(),
  entities: z.array(entitySchema).optional(),
});

export interface ParsedDomain {
  expiresAt?: string;
  registeredAt?: string;
  lastChangedAt?: string;
  registrar?: string;
  statuses: string[];
  nameservers: string[];
}

function vcardFullName({
  vcard,
}: {
  vcard: z.infer<typeof vcardSchema>;
}): string | undefined {
  for (const property of vcard[1]) {
    if (property[0] === "fn" && typeof property[3] === "string") {
      return property[3];
    }
  }
  return undefined;
}

function eventDate({
  events,
  action,
}: {
  events: z.infer<typeof eventSchema>[];
  action: string;
}): string | undefined {
  const found = events.find((event) => event.eventAction === action);
  if (!found) return undefined;
  const time = Date.parse(found.eventDate);
  return Number.isNaN(time) ? undefined : new Date(time).toISOString();
}

/** Pull the assertable facts out of an RDAP domain object. */
export function parseRdapDomain({
  domain,
}: {
  domain: z.infer<typeof rdapDomainSchema>;
}): ParsedDomain {
  const events = domain.events ?? [];
  const registrarEntity = (domain.entities ?? []).find((entity) =>
    entity.roles?.includes("registrar"),
  );
  const registrar =
    (registrarEntity?.vcardArray
      ? vcardFullName({ vcard: registrarEntity.vcardArray })
      : undefined) ?? registrarEntity?.publicIds?.[0]?.identifier;
  const nameservers = (domain.nameservers ?? [])
    .map((server) => server.ldhName?.toLowerCase())
    .filter((name): name is string => name !== undefined && name !== "")
    .toSorted();
  return {
    expiresAt: eventDate({ events, action: "expiration" }),
    registeredAt: eventDate({ events, action: "registration" }),
    lastChangedAt: eventDate({ events, action: "last changed" }),
    registrar,
    statuses: [...(domain.status ?? [])].toSorted(),
    nameservers,
  };
}

/** Whole days from `now` until `expiresAt` (floor; negative after expiry). */
export function daysUntil({
  expiresAt,
  now = Date.now(),
}: {
  expiresAt: string;
  now?: number;
}): number {
  return Math.floor((Date.parse(expiresAt) - now) / 86_400_000);
}
