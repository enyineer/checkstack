import { createClientDefinition, proc } from "@checkstack/common";
import { z } from "zod";
import { outboundProxyAccess } from "./access";
import {
  DescribedCertificateSchema,
  InspectCertificatesResultSchema,
  TlsTestResultSchema,
} from "./certificates";
import { DownloadPlanSchema, TestDownloadResultSchema } from "./download";
import {
  OfflineArtifactSchema,
  OfflineBundleExportSchema,
} from "./offline-bundle";
import { pluginMetadata } from "./plugin-metadata";
import { outboundProxySettings } from "./proxy-settings";

/** Common metadata of every procedure here: platform admins only, never team-scoped. */
const adminOnly = {
  userType: "user" as const,
  access: [outboundProxyAccess.settings],
  instanceAccess: { by: "global" as const },
};

/**
 * The outbound network contract: the settings get/update procedures, the
 * download and TLS tests, certificate inspection and the offline bundle
 * export. All are platform-admin only (`outbound-proxy.settings.manage`, never
 * team-scoped). The tests make outbound requests, so they are POST.
 */
export const outboundProxyContract = {
  ...outboundProxySettings.procedures,

  planDownload: proc({
    ...adminOnly,
    ai: {
      label: "Plan download",
      effect: "read",
      description:
        "Show which URLs a download of the given URL would try (mirror first, then the original when fallback is allowed), without fetching anything.",
    },
  })
    .input(z.object({ url: z.string().max(2048) }))
    .output(DownloadPlanSchema),

  testDownload: proc({
    docs: {
      summary: "Probe a download URL and its mirrors",
      sideEffects: ["Contacts the configured or given address; nothing is stored."],
    },
    ...adminOnly,
    ai: {
      label: "Test download",
      effect: "mutate",
      description:
        "Probe a download URL with a HEAD request on every URL of its plan (mirror, then original), through the proxy and trusted certificates, and report each outcome.",
    },
  })
    .input(z.object({ url: z.string().max(2048) }))
    .output(TestDownloadResultSchema),

  testMirrorRule: proc({
    docs: {
      summary: "Probe a sample URL through a saved mirror rule",
      sideEffects: ["Contacts the configured or given address; nothing is stored."],
    },
    ...adminOnly,
    ai: {
      label: "Test mirror rule",
      effect: "mutate",
      names: {
        ruleId: { noun: "mirror rule", read: { procedure: "getOutboundProxySettings", items: "mirrorRules" } },
      },
      description:
        "Test a saved mirror rule: rewrite a sample URL with it and send a HEAD request to the mirror through the proxy and trusted certificates (with the rule's credentials).",
    },
  })
    .input(
      z.object({
        ruleId: z.string().min(1).max(64),
        /** A URL under the rule's match prefix; defaults to the prefix itself. */
        sampleUrl: z.string().max(2048).optional(),
      }),
    )
    .output(TestDownloadResultSchema),

  testTlsHost: proc({
    docs: {
      summary: "Check the TLS connection to a host",
      sideEffects: ["Contacts the configured or given address; nothing is stored."],
    },
    ...adminOnly,
    ai: {
      label: "Test TLS host",
      effect: "mutate",
      description:
        "Connect to host:port over TLS and report the certificate chain it presents and whether it validates with the current trusted certificates.",
    },
  })
    .input(
      z.object({
        host: z.string().min(1).max(253),
        port: z.number().int().min(1).max(65_535).default(443),
      }),
    )
    .output(TlsTestResultSchema),

  inspectCertificates: proc({
    ...adminOnly,
    operationType: "mutation",
    ai: {
      label: "Inspect certificates",
      effect: "read",
      description:
        "Parse pasted PEM text and describe its certificates (subject, issuer, fingerprint, validity). Refuses private keys. Stores nothing.",
    },
  })
    .input(z.object({ pem: z.string().max(400_000) }))
    .output(InspectCertificatesResultSchema),

  describeTrustedCertificates: proc({
    ...adminOnly,
    ai: {
      label: "Describe trusted certificates",
      effect: "read",
      description:
        "List the trusted certificates with subject, issuer, fingerprint and validity (expired and expiring-soon are flagged).",
    },
  }).output(z.array(DescribedCertificateSchema)),

  listOfflineArtifacts: proc({
    ...adminOnly,
    ai: {
      label: "List files Checkstack downloads",
      effect: "read",
      description:
        "List the files features download (title, group, URL, SHA-256, size, license) and the URL the platform requests for each with the current mirror rules.",
    },
  }).output(z.array(OfflineArtifactSchema)),

  exportOfflineBundle: proc({
    ...adminOnly,
    operationType: "mutation",
    ai: {
      label: "Export offline bundle",
      effect: "read",
      description:
        "Export the offline bundle: a JSON manifest of the pinned artifacts and a shell script that downloads and verifies them, to seed a mirror for an air-gapped install.",
    },
  }).output(OfflineBundleExportSchema),
};

/**
 * Client definition for type-safe `forPlugin` usage:
 * `const client = rpcApi.forPlugin(OutboundProxyApi);`
 */
export const OutboundProxyApi = createClientDefinition({ plugin: pluginMetadata, contract: outboundProxyContract });
