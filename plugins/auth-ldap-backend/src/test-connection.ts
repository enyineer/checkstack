import {
  Client as LdapClient,
  InvalidCredentialsError,
  NoSuchObjectError,
  SizeLimitExceededError,
} from "ldapts";
import { extractErrorMessage } from "@checkstack/common";
import type { AuthStrategyTestResult } from "@checkstack/backend-api";

/** The slice of an LDAP config the connection test reads. */
export interface LdapTestConfig {
  url: string;
  bindDN?: string | undefined;
  bindPassword?: string | undefined;
  baseDN: string;
  searchFilter: string;
  timeout: number;
  tlsOptions: { rejectUnauthorized: boolean; ca?: string | undefined };
}

/** The slice of an `ldapts` client the test drives (so tests pass a fake). */
export interface LdapTestClient {
  bind(dn: string, password: string): Promise<unknown>;
  search(
    baseDN: string,
    options: {
      filter: string;
      scope: "sub";
      attributes: string[];
      returnAttributeValues: boolean;
      sizeLimit: number;
    },
  ): Promise<{ searchEntries: unknown[] }>;
  unbind(): Promise<unknown>;
}

/** The most entries one test counts; more is reported as "more than N". */
export const LDAP_TEST_SIZE_LIMIT = 1000;

function defaultCreateClient({ config }: { config: LdapTestConfig }): LdapTestClient {
  const secure = config.url.startsWith("ldaps://");
  return new LdapClient({
    url: config.url.trim(),
    timeout: config.timeout,
    tlsOptions: secure
      ? {
          rejectUnauthorized: config.tlsOptions.rejectUnauthorized,
          ...(config.tlsOptions.ca ? { ca: config.tlsOptions.ca } : {}),
        }
      : undefined,
  });
}

/**
 * The search filter with the login-name placeholder opened up to a wildcard, so
 * one search counts every user the filter can match. `{0}` is the admin's own
 * template: this is not a user-controlled value, so it is not escaped.
 */
export function ldapTestFilter({ template }: { template: string }): string {
  return template.replaceAll("{0}", "*");
}

/**
 * Check a draft LDAP configuration: connect, bind with the service account,
 * and run the user search once, counting the entries that match. Reports the
 * count only, never the entries. A failure to connect, bind or search is an
 * `ok: false` result with the reason; this function does not throw.
 *
 * Entry point for the real-protocol tests (OpenLDAP): pass the parsed config.
 */
export async function testLdapConfig({
  config,
  createClient = defaultCreateClient,
}: {
  config: LdapTestConfig;
  createClient?: (args: { config: LdapTestConfig }) => LdapTestClient;
}): Promise<AuthStrategyTestResult> {
  const client = createClient({ config });
  const hasServiceAccount = Boolean(config.bindDN && config.bindPassword);
  let stage: "connect" | "search" = "connect";
  try {
    if (config.bindDN && config.bindPassword) {
      await client.bind(config.bindDN, config.bindPassword);
    }
    stage = "search";
    const filter = ldapTestFilter({ template: config.searchFilter });
    let count: number;
    let capped = false;
    try {
      const result = await client.search(config.baseDN, {
        filter,
        scope: "sub",
        // No attributes: only the matches are counted, none of their data is read.
        attributes: ["1.1"],
        returnAttributeValues: false,
        sizeLimit: LDAP_TEST_SIZE_LIMIT,
      });
      count = result.searchEntries.length;
    } catch (error) {
      if (!(error instanceof SizeLimitExceededError)) throw error;
      count = LDAP_TEST_SIZE_LIMIT;
      capped = true;
    }
    const account = hasServiceAccount
      ? "bound with the service account"
      : "connected without a service account (anonymous search)";
    if (count === 0) {
      return {
        ok: false,
        message: `Connected and ${account}, but the user search matched no entries. Check the user base DN and the search filter.`,
        details: `Base DN: ${config.baseDN}\nFilter tried: ${filter}`,
      };
    }
    const matched = capped ? `more than ${LDAP_TEST_SIZE_LIMIT}` : String(count);
    return {
      ok: true,
      message: `Connected and ${account}. The user search matched ${matched} ${count === 1 && !capped ? "entry" : "entries"}.`,
      details: `Base DN: ${config.baseDN}\nFilter tried: ${filter}`,
    };
  } catch (error) {
    return { ok: false, ...describeLdapFailure({ error, stage, config }) };
  } finally {
    await client.unbind().catch(() => {});
  }
}

function describeLdapFailure({
  error,
  stage,
  config,
}: {
  error: unknown;
  stage: "connect" | "search";
  config: LdapTestConfig;
}): { message: string; details: string } {
  const details = extractErrorMessage(error, "Unknown error");
  if (error instanceof InvalidCredentialsError) {
    return {
      message: "The directory rejected the service account. Check the bind DN and password.",
      details,
    };
  }
  if (error instanceof NoSuchObjectError) {
    return {
      message: `The user base DN does not exist on the server: ${config.baseDN}.`,
      details,
    };
  }
  if (stage === "search") {
    return {
      message: "The directory refused the user search. Check the base DN, the search filter and what the service account may read.",
      details,
    };
  }
  return {
    message: `Could not connect to ${config.url.trim()}. Check the URL, the port, the certificate and that the server is reachable.`,
    details,
  };
}
