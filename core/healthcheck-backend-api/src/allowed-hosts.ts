import { isIP } from "node:net";
import { isDestinationSchema, schemaAlternatives, withConfigMeta } from "@checkstack/common";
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
 * calls {@link assertAllowedHost} itself. The list is a destination field, so
 * changing it asks for the credentials again like changing the address does.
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
      "The only hosts this check may connect to. Fill it in when the address uses environment or system fields: whoever can edit those fields can otherwise send this check's credentials to another server.",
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

/** Every non-blank text an `x-destination` field of `value` holds. */
function destinationTexts({
  schema,
  value,
}: {
  schema: z.ZodTypeAny;
  value: unknown;
}): string[] {
  if (value === undefined || value === null) return [];
  if (isDestinationSchema(schema)) {
    return typeof value === "string" && value.trim() !== "" ? [value] : [];
  }
  return schemaAlternatives(schema).flatMap((alternative) => {
    if (alternative instanceof z.ZodArray && Array.isArray(value)) {
      return value.flatMap((item) =>
        destinationTexts({ schema: alternative.element as z.ZodTypeAny, value: item }),
      );
    }
    if (alternative instanceof z.ZodObject && typeof value === "object") {
      const entries = new Map(Object.entries(value));
      return Object.entries(alternative.shape as Record<string, z.ZodTypeAny>).flatMap(
        ([key, child]) => destinationTexts({ schema: child, value: entries.get(key) }),
      );
    }
    return [];
  });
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
