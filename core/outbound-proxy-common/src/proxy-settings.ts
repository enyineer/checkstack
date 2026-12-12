import { defineSettings, field, secret } from "@checkstack/common";
import { z } from "zod";
import { outboundProxyAccess } from "./access";

/** The longest proxy URL / no-proxy list accepted, in characters. */
export const MAX_PROXY_VALUE_LENGTH = 2048;

/**
 * The outbound proxy settings: the proxy for calls to the public internet
 * (update checks and usage reports) and the hosts that bypass it.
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
          "The proxy for outbound calls to the public internet (update checks and usage reports). Stored securely and never shown again; leave empty to keep the current value.",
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
});
export type OutboundProxySettings = z.infer<typeof OutboundProxySettingsSchema>;

/**
 * The outbound proxy settings. The id is the PERSISTED config id. Global-only
 * (no team grant): the setting is instance-wide.
 */
export const outboundProxySettings = defineSettings({
  id: "outbound-proxy",
  version: 1,
  schema: OutboundProxySettingsSchema,
  default: {},
  access: outboundProxyAccess.settings,
  names: {
    get: "getOutboundProxySettings",
    update: "updateOutboundProxySettings",
  },
  ai: {
    get: "Get the outbound proxy settings for calls to the public internet: the proxy URL (never returned) and the no-proxy list that bypasses it.",
    update:
      "Change the outbound proxy for calls to the public internet (update checks and usage reports): set the proxy URL and the no-proxy list. An empty proxy URL keeps the stored value.",
  },
});
