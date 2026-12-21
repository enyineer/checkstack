import {
  defineSettings,
  field,
  migrationChain,
  secret,
  withConfigMeta,
} from "@checkstack/common";
import { z } from "zod";
import { outboundProxyAccess } from "./access";
import { MirrorAuthSchemeSchema } from "./mirror-rules";
import { PemCertificateSchema } from "./pem";

/** The longest proxy URL / no-proxy list accepted, in characters. */
export const MAX_PROXY_VALUE_LENGTH = 2048;
/** The most trusted certificates and mirror rules one instance keeps. */
export const MAX_TRUSTED_CERTIFICATES = 100;
export const MAX_MIRROR_RULES = 50;

const urlPrefix = z
  .string()
  .trim()
  .max(MAX_PROXY_VALUE_LENGTH)
  .regex(/^https?:\/\/[^\s?#]+$/i, {
    message: "Enter an http:// or https:// URL prefix without a query string.",
  });

/** One trusted certificate: public data, stored as plain PEM. */
export const TrustedCertificateSchema = z.object({
  id: z.string().min(1).max(64),
  /** What the admin calls it (for example "Corporate proxy root CA"). */
  name: z.string().trim().min(1).max(100),
  pem: PemCertificateSchema,
});
export type TrustedCertificate = z.infer<typeof TrustedCertificateSchema>;

/**
 * One mirror rule: requests whose URL starts with `match` are sent to
 * `replaceWith` instead (rules are ordered, the first enabled match wins).
 * `credentialsSecretName` NAMES a platform secret (never a value): its value is
 * `user:password` for `basic` or the token for `bearer`, resolved at download
 * time and sent only to the mirror's own origin.
 */
export const MirrorRuleSchema = z.object({
  id: z.string().min(1).max(64),
  name: z.string().trim().max(100).default(""),
  enabled: z.boolean().default(true),
  match: urlPrefix,
  replaceWith: urlPrefix,
  credentialsSecretName: z
    .string()
    .regex(/^[a-zA-Z][a-zA-Z0-9_-]*$/)
    .max(200)
    .optional(),
  credentialsScheme: MirrorAuthSchemeSchema.default("basic"),
});
export type MirrorRule = z.infer<typeof MirrorRuleSchema>;

/**
 * The outbound network settings: the proxy for calls to the public internet,
 * extra trusted certificates, and mirror rules for downloads.
 *
 * `proxyUrl` is a `secret()`: a proxy URL often carries credentials, so it is
 * encrypted at rest and never returned to the browser. The form shows the
 * stored-secret state; leaving it empty keeps the stored value.
 */
export const OutboundProxySettingsSchema = z.object({
  proxyUrl: field
    .ui(
      secret()
        .max(MAX_PROXY_VALUE_LENGTH)
        .regex(/^https?:\/\/\S+$/i, {
          message: "Enter an http:// or https:// URL.",
        }),
      {
        label: "Proxy URL",
        description:
          "The proxy for outbound downloads and calls to the public internet (downloads, update checks, usage reports). Stored securely and never shown again; leave empty to keep the current value.",
        placeholder: "http://proxy.internal:3128",
      },
    )
    .optional(),
  noProxy: field
    .text({
      label: "Bypass proxy for",
      description:
        "Comma-separated hosts or domains that connect directly, without the proxy (for example localhost, .internal).",
      maxLength: MAX_PROXY_VALUE_LENGTH,
      placeholder: "localhost, .internal",
    })
    .optional(),
  // The next three have their own sections on the page (a certificate list, an
  // ordered rule editor, a switch), so the generic proxy form hides them.
  trustedCertificates: withConfigMeta({
    schema: z
      .array(TrustedCertificateSchema)
      .max(MAX_TRUSTED_CERTIFICATES)
      .default([])
      .describe(
        "Extra trusted certificates for outbound TLS, added to the system roots.",
      ),
    meta: { "x-hidden": true },
  }),
  mirrorRules: withConfigMeta({
    schema: z
      .array(MirrorRuleSchema)
      .max(MAX_MIRROR_RULES)
      .default([])
      .describe("Ordered rules that send matching download URLs to a mirror."),
    meta: { "x-hidden": true },
  }),
  allowDirectFallback: withConfigMeta({
    schema: z
      .boolean()
      .default(true)
      .describe(
        "When a mirror fails, also try the original upstream URL. Turn off where the upstream must never be contacted directly.",
      ),
    meta: { "x-hidden": true },
  }),
});
export type OutboundProxySettings = z.infer<typeof OutboundProxySettingsSchema>;

/** The stored shape of version 1: the proxy and its bypass list only. */
export interface OutboundProxySettingsV1 {
  proxyUrl?: string;
  noProxy?: string;
}

/**
 * The outbound network settings. The id is the PERSISTED config id. Global-only
 * (no team grant): the setting is instance-wide.
 */
export const outboundProxySettings = defineSettings({
  id: "outbound-proxy",
  version: 2,
  schema: OutboundProxySettingsSchema,
  migrations: migrationChain<OutboundProxySettingsV1>({
    examples: [
      {},
      {
        proxyUrl: "http://proxy.example.test:3128",
        noProxy: "localhost, .internal",
      },
    ],
  }).step({
    fromVersion: 1,
    toVersion: 2,
    description:
      "Add trusted certificates, mirror rules and the upstream fallback toggle (empty / on); the proxy and bypass list carry over unchanged.",
    migrate: (v1) => ({
      ...v1,
      trustedCertificates: [],
      mirrorRules: [],
      allowDirectFallback: true,
    }),
  }),
  default: {
    trustedCertificates: [],
    mirrorRules: [],
    allowDirectFallback: true,
  },
  access: outboundProxyAccess.settings,
  names: {
    get: "getOutboundProxySettings",
    update: "updateOutboundProxySettings",
  },
  ai: {
    get: {
      title: "Get outbound network settings",
      description:
        "Get the outbound network settings: the proxy URL (never returned), the no-proxy list, the extra trusted certificates, the mirror rules and the upstream fallback toggle.",
    },
    update: {
      title: "Update outbound network settings",
      description:
        "Change the outbound network settings: proxy, no-proxy list, trusted certificates (public PEM only), ordered mirror rules and the upstream fallback toggle. A rule or certificate list is replaced as a whole; an empty proxy URL keeps the stored value. Check a change with the download test first.",
    },
  },
});
