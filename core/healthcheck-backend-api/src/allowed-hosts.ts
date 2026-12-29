import { isIP } from "node:net";
import {
  getConfigMeta,
  isDestinationSchema,
  isSecretClearSentinel,
  isSecretSchema,
  schemaAlternatives,
  withConfigMeta,
} from "@checkstack/common";
import { z } from "zod";

/** The config key of {@link allowedHostsConfig}. */
const ALLOWED_HOSTS_KEY = "allowedHosts";

/** `api.example.com`, `10.0.0.5`, `fd00::1` or `*.example.com`. */
const isHostPattern = (value: string): boolean =>
  isIP(value) !== 0 || /^(?:\*\.)?[\w-]+(?:\.[\w-]+)*$/.test(value);

/**
 * The hosts a check with credentials may connect to. Spread it into the config
 * schema of a strategy that has a secret and a templatable address:
 *
 * ```ts
 * export const myConfigSchema = baseStrategyConfigSchema.extend({
 *   host: configString({ "x-templatable": true, "x-destination": true }),
 *   password: secret({ id: "password" }),
 *   ...allowedHostsConfig,
 * });
 * ```
 *
 * `{{ system.metadata.* }}` and `{{ environment.* }}` in an address are filled
 * with values of people who may not use the check's credentials. The execution
 * engine compares every rendered `x-destination` field with this list; a
 * strategy that connects to an address no such field holds (a redirect, a step)
 * calls {@link assertAllowedHost} itself (the browser check compares in its
 * worker). A check that combines such an address with a credential cannot be
 * saved without the list ({@link findMissingAllowedHosts}). The list is a
 * destination field, so changing it asks for the credentials again like
 * changing the address does.
 */
export const allowedHostsConfig = {
  [ALLOWED_HOSTS_KEY]: withConfigMeta({
    schema: z
      .array(
        z
          .string()
          .max(253)
          .refine((value) => isHostPattern(value), {
            message: "Enter a host such as api.example.com, or *.example.com for all its subdomains.",
          })
          .describe("A host such as api.example.com, or *.example.com for all its subdomains."),
      )
      .max(50),
    meta: { "x-destination": true },
  })
    .optional()
    .describe(
      "The only hosts this check may connect to. Required when the check has credentials and its address uses environment or system fields: whoever can edit those fields could otherwise send the credentials to another server.",
    )
    .meta({ title: "Allowed hosts" }),
};

const allowedHostsSchema = z.looseObject({
  [ALLOWED_HOSTS_KEY]: z.array(z.string()).optional(),
});

/** The configured list, or `undefined` when the check has none. */
export function allowedHostsOf({ config }: { config: unknown }): string[] | undefined {
  const hosts = allowedHostsSchema.parse(config ?? {}).allowedHosts;
  return hosts && hosts.length > 0 ? hosts : undefined;
}

const normalizeHost = (host: string): string =>
  host.toLowerCase().replace(/^\[(.*)\]$/, "$1").replace(/\.$/, "");

/**
 * The host of a URL, a bare host or `host:port`. `undefined` when the text is
 * anything else: the caller then refuses it, since another parser might read a
 * different host out of it.
 */
function hostOf(address: string): string | undefined {
  if (isIP(address) !== 0) return address.toLowerCase();
  if (/^[a-z][\w+.-]*:\/\//i.test(address)) {
    const host = URL.canParse(address) ? new URL(address).hostname : "";
    return host === "" ? undefined : normalizeHost(host);
  }
  const bare = /^(\[[\da-f:.]+\]|[\w.-]+)(?::\d+)?$/i.exec(address)?.[1];
  return bare === undefined ? undefined : normalizeHost(bare);
}

/** Throws when `address` is not on the list. No list means no restriction. */
export function assertAllowedHost({
  allowedHosts,
  address,
}: {
  allowedHosts: readonly string[] | undefined;
  address: string;
}): void {
  if (!allowedHosts || allowedHosts.length === 0) return;
  const host = hostOf(address.trim());
  const allowed =
    host !== undefined &&
    allowedHosts.some((entry) => {
      const pattern = normalizeHost(entry);
      return pattern.startsWith("*.")
        ? host.endsWith(pattern.slice(1))
        : host === pattern;
    });
  if (allowed) return;
  throw new Error(
    host === undefined
      ? "The address of this check is not a valid host, so it cannot be compared with its allowed hosts."
      : `The host "${host}" is not one of the allowed hosts of this check.`,
  );
}

/**
 * Visit every field of `value` its schema describes. A field with one of our
 * markers (secret, secret mapping, destination) is visited whole.
 */
function visitFields({
  schema,
  value,
  name,
  visit,
}: {
  schema: z.ZodTypeAny;
  value: unknown;
  /** The key the value sits under, `undefined` for the config itself. */
  name?: string;
  visit: (field: { schema: z.ZodTypeAny; value: unknown; name?: string }) => void;
}): void {
  if (value === undefined || value === null) return;
  const isMarked = (candidate: z.ZodTypeAny): boolean =>
    isDestinationSchema(candidate) ||
    isSecretSchema(candidate) ||
    getConfigMeta(candidate)?.["x-secret-env"] === true;
  // The marker may sit on a wrapper, so the schema itself is asked first.
  for (const alternative of isMarked(schema) ? [schema] : schemaAlternatives(schema)) {
    if (isMarked(alternative) || typeof value !== "object") {
      visit({ schema: alternative, value, name });
    } else if (alternative instanceof z.ZodArray && Array.isArray(value)) {
      for (const item of value) {
        visitFields({ schema: alternative.element as z.ZodTypeAny, value: item, name, visit });
      }
    } else if (alternative instanceof z.ZodRecord) {
      for (const [key, item] of Object.entries(value)) {
        visitFields({ schema: alternative.def.valueType as z.ZodTypeAny, value: item, name: key, visit });
      }
    } else if (alternative instanceof z.ZodObject) {
      const entries = new Map(Object.entries(value));
      for (const [key, child] of Object.entries(alternative.shape as Record<string, z.ZodTypeAny>)) {
        visitFields({ schema: child, value: entries.get(key), name: key, visit });
      }
    }
  }
}

/** Every non-blank text an `x-destination` field of `value` holds. */
function destinationTexts({
  schema,
  value,
}: {
  schema: z.ZodTypeAny;
  value: unknown;
}): string[] {
  const texts: string[] = [];
  visitFields({
    schema,
    value,
    visit: (field) => {
      if (
        isDestinationSchema(field.schema) &&
        typeof field.value === "string" &&
        field.value.trim() !== ""
      ) {
        texts.push(field.value);
      }
    },
  });
  return texts;
}

/**
 * The references the check fills itself at run time. Every other `{{ ... }}` is
 * filled with other people's values, also one written after a dollar sign.
 */
const RUN_TIME_REFERENCE =
  /\$\{\{\s*(?:env\.\w+|steps\.\w+\.\w+|secrets\.[\w-]+)\s*\}\}/g;

/**
 * Whether a template can change the host of `address`. It cannot once a literal
 * scheme and host are closed by a `/`, `?` or `#`, as in
 * `https://api.example.com/{{ environment.path }}`. Everything before that can:
 * a port of `1@other.example` moves the host too.
 */
function hasTemplatedHost(address: string): boolean {
  const text = address.replaceAll(RUN_TIME_REFERENCE, "x");
  const at = text.indexOf("{{");
  if (at === -1) return false;
  return !/^\s*[a-z][\w+.-]*:\/\/[^/?#\\\s]+[/?#]/i.test(text.slice(0, at));
}

/** One config with the schema that describes it. */
export interface CheckConfigPart {
  schema: z.ZodTypeAny;
  config: unknown;
}

/** Whether a value the platform holds or was just given is used by this field. */
const holdsCredential = ({ schema, value }: { schema: z.ZodTypeAny; value: unknown }): boolean => {
  if (isSecretSchema(schema)) {
    return typeof value === "string"
      ? value.trim() !== "" && !isSecretClearSentinel(value)
      : typeof value === "object";
  }
  return (
    getConfigMeta(schema)?.["x-secret-env"] === true &&
    typeof value === "object" &&
    value !== null &&
    Object.keys(value).length > 0
  );
};

/**
 * PURE: why a check may not be saved without a list of allowed hosts, or
 * `undefined` when it may. Pass the configs as they would be stored, with kept
 * secrets put back, so that a blank secret means "has none".
 *
 * Besides `x-destination` fields, a text field named `url` counts as an
 * address: the steps of a flow render their own templates, so their URLs carry
 * no marker.
 */
export function findMissingAllowedHosts({
  strategy,
  collectors,
}: {
  strategy: CheckConfigPart;
  collectors: readonly CheckConfigPart[];
}): string | undefined {
  const supportsList = schemaAlternatives(strategy.schema).some(
    (schema) => schema instanceof z.ZodObject && ALLOWED_HOSTS_KEY in schema.shape,
  );
  if (!supportsList) return undefined;
  const listed = allowedHostsSchema.safeParse(strategy.config ?? {});
  // A malformed list is the schema's to report.
  if (!listed.success || (listed.data.allowedHosts ?? []).length > 0) return undefined;

  let hasCredential = false;
  let hasOpenAddress = false;
  for (const { schema, config } of [strategy, ...collectors]) {
    visitFields({
      schema,
      value: config,
      visit: (field) => {
        hasCredential ||= holdsCredential(field);
        hasOpenAddress ||=
          (field.name === "url" || isDestinationSchema(field.schema)) &&
          typeof field.value === "string" &&
          hasTemplatedHost(field.value);
      },
    });
  }
  if (!hasCredential || !hasOpenAddress) return undefined;
  return "List the hosts this check may connect to. It has credentials, and its address uses environment or system fields, so whoever can edit those fields could otherwise send the credentials to another server.";
}

/** Check every destination field of a RENDERED strategy or collector config. */
export function assertAllowedDestinations({
  allowedHosts,
  schema,
  config,
}: {
  allowedHosts: readonly string[] | undefined;
  schema: z.ZodTypeAny;
  config: unknown;
}): void {
  if (!allowedHosts) return;
  for (const address of destinationTexts({ schema, value: config })) {
    assertAllowedHost({ allowedHosts, address });
  }
}
