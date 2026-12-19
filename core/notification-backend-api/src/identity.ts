/**
 * Personal channel identities: how a notification channel finds and proves a
 * person's address on the outside system (a Backstage user ref, a chat id).
 *
 * A strategy opts in with {@link NotificationStrategy.personal}. It declares the
 * address as data (a zod schema) and, optionally, two ways the platform can find
 * it: signing in to the outside system (`login`) and listing its directory
 * (`directory`). The platform does the rest: discovery and matching, conflict
 * detection, confirmation codes, sign-in (PKCE, ID-token checks), re-validation,
 * prompts and delivery. Nothing is sent to an address before it is proven: by a
 * sign-in, a code the person received there, or an admin-vouched field mapping.
 */
import type { z } from "zod";
import type { Logger } from "@checkstack/backend-api";

/** One person in the outside system's directory. */
export interface PersonalDirectoryEntry<TAddress> {
  /** The address the channel delivers to. */
  address: TAddress;
  /** Display name, shown in suggestions ("We found you in Backstage as ..."). */
  displayName?: string;
  /**
   * Values of the requested fields, by field path (see
   * {@link PersonalDirectory.fields}). Missing or empty values are left out.
   */
  values: Record<string, string>;
}

/** A page of directory entries. */
export interface PersonalDirectoryPage<TAddress> {
  entries: PersonalDirectoryEntry<TAddress>[];
  /** Cursor of the next page; absent on the last page. */
  nextCursor?: string;
}

/**
 * The outside system's people directory, for discovery suggestions and
 * re-validation. Throw from `list` / `lookup` when the system is unreachable;
 * the platform then leaves every identity as it was and retries later.
 */
export interface PersonalDirectory<TConfig, TAddress> {
  /**
   * Fields an admin can match on, path to label, e.g.
   * `{ "spec.profile.email": "Email", "metadata.name": "Entity name" }`.
   */
  fields: Record<string, string>;
  /** The field compared with a person's verified email by default. */
  emailField: string;
  /**
   * Lets an admin type a field of their own after `prefix`, e.g. an annotation
   * (`metadata.annotations.` + `acme.com/ldap-uid`).
   */
  customField?: { prefix: string; label: string; placeholder?: string };
  /** One page of people, with the values of `fields`. */
  list(args: {
    config: TConfig;
    cursor?: string;
    fields: string[];
    logger: Logger;
  }): Promise<PersonalDirectoryPage<TAddress>>;
  /**
   * Look up one address: the entry, or `undefined` when it does not exist.
   * Used to check a hand-typed or saved address before a code is sent to it.
   */
  lookup(args: {
    config: TConfig;
    address: TAddress;
    fields: string[];
    logger: Logger;
  }): Promise<PersonalDirectoryEntry<TAddress> | undefined>;
}

/**
 * Sign in to the outside system to prove the address (OpenID Connect,
 * authorization code + PKCE). Data only: the platform runs the discovery probe,
 * the redirect, the token exchange and the ID-token checks (`iss`, `aud`,
 * `nonce`, `exp`, signature against `jwks_uri`). No token is stored.
 */
/**
 * How Checkstack identifies itself to the sign-in server:
 * - `static`: a client the admin registered there (id, optional secret).
 * - `metadata-document`: OAuth Client ID Metadata Documents (CIMD). The
 *   platform serves the document and uses its URL as the client id, so the
 *   admin registers nothing per client; the server must allow that URL.
 */
export type PersonalLoginClient =
  | { type: "static"; clientId: string; clientSecret?: string }
  | { type: "metadata-document" };

export interface PersonalLoginSpec<TAddress> {
  /** The OpenID discovery document (`.../.well-known/openid-configuration`). */
  discoveryUrl: string;
  client: PersonalLoginClient;
  /** Scopes to request; default `["openid"]`. */
  scopes?: string[];
  /**
   * Accepted ID-token audiences. Default `[clientId]`. A server that signs
   * its ID tokens with a fixed audience (Backstage uses `backstage`) lists it
   * here. The token is only ever taken from the back-channel token exchange
   * (code + PKCE verifier), never from the browser.
   */
  audiences?: string[];
  /**
   * `required` (default): the ID token must echo the nonce. `if-present`: check
   * it only when the server includes one (Backstage does not; PKCE and the
   * back-channel exchange still bind the code to this sign-in).
   */
  nonce?: "required" | "if-present";
  /** The address the verified ID-token claims prove, or `undefined`. */
  toAddress(args: { claims: Record<string, unknown> }): TAddress | undefined;
}

/**
 * Turn what an older release stored into an address, so an upgrade keeps
 * delivering. Used once by the platform's identity import.
 */
export interface PersonalLegacy<TConfig, TAddress> {
  /**
   * The address a person saved in the channel's old per-user settings (the raw
   * stored record; parse it yourself), or `undefined`.
   */
  fromUserConfig?(args: {
    userConfig: Record<string, unknown>;
    config: TConfig;
  }): TAddress | undefined;
  /**
   * The address the old release GUESSED for a person who saved nothing (e.g.
   * from their email). The platform keeps it only when the directory confirms
   * it: the guessed entry exists and its email field equals the person's
   * verified email.
   */
  guess?(args: { email: string; config: TConfig }): TAddress | undefined;
}

/**
 * A channel that reaches PEOPLE through a typed, proven address. The platform
 * stores one address per (person, channel) and passes
 * `contact({ address })` to `send` as the `contact`.
 */
export interface NotificationPersonalChannel<TConfig, TAddress> {
  /** The address schema; stored addresses are parsed through it. */
  address: z.ZodType<TAddress>;
  /** How the address reads to people, e.g. `user:default/jane.doe`. */
  describe(args: { address: TAddress }): string;
  /** The `contact` string `send` receives for this address. */
  contact(args: { address: TAddress }): string;
  /**
   * The key two people must not share (conflict detection). Default: the
   * contact, lower-cased.
   */
  key?(args: { address: TAddress }): string;
  /** Parse what a person types into an address (manual entry), or `undefined`. */
  parseInput(args: { input: string; config: TConfig }): TAddress | undefined;
  /** Placeholder / hint for manual entry, e.g. `user:default/jane.doe`. */
  inputHint?: string;
  /** Optional sign-in proof; return `undefined` while it is not configured. */
  login?(args: { config: TConfig }): PersonalLoginSpec<TAddress> | undefined;
  /** Optional directory for suggestions and re-validation. */
  directory?: PersonalDirectory<TConfig, TAddress>;
  /** Optional upgrade path from an older release's stored settings. */
  legacy?: PersonalLegacy<TConfig, TAddress>;
}

/** Default identity key: the contact, lower-cased. */
export function personalAddressKey<TConfig, TAddress>({
  personal,
  address,
}: {
  personal: Pick<
    NotificationPersonalChannel<TConfig, TAddress>,
    "key" | "contact"
  >;
  address: TAddress;
}): string {
  return personal.key
    ? personal.key({ address })
    : personal.contact({ address }).trim().toLowerCase();
}
