import { z } from "zod";

/**
 * What can go wrong with a download, classified so the UI and the logs say
 * what to do about it. `checksum-mismatch` and `size-mismatch` mean bytes were
 * received but are not the pinned artifact: the content is discarded.
 */
export const DownloadErrorKindSchema = z.enum([
  "config",
  "dns",
  "connect",
  "timeout",
  "tls-untrusted",
  "tls-other",
  "proxy-auth",
  "proxy",
  "unauthorized",
  "forbidden",
  "not-found",
  "http",
  "size-mismatch",
  "checksum-mismatch",
  "aborted",
]);
export type DownloadErrorKind = z.infer<typeof DownloadErrorKindSchema>;

/** One thing tried: a URL, how it ended. */
export const DownloadAttemptSchema = z.object({
  url: z.string(),
  /** The mirror rule that produced the URL; absent for the original URL. */
  mirrorRuleId: z.string().optional(),
  direct: z.boolean(),
  kind: DownloadErrorKindSchema,
  status: z.number().int().optional(),
  message: z.string(),
});
export type DownloadAttempt = z.infer<typeof DownloadAttemptSchema>;

/** The next step an admin can take for a failure kind. */
export function downloadErrorHint({
  kind,
}: {
  kind: DownloadErrorKind;
}): string {
  switch (kind) {
    case "tls-untrusted": {
      return "The server certificate is not trusted. If a corporate proxy re-signs HTTPS traffic, add its root certificate under Settings > Outbound network > Trusted certificates.";
    }
    case "tls-other": {
      return "The TLS handshake failed. Check the URL scheme and port, and that the server (or proxy) speaks TLS there.";
    }
    case "proxy-auth": {
      return "The proxy asked for authentication (407). Put the credentials in the proxy URL, for example http://user:password@proxy:3128.";
    }
    case "proxy": {
      return "The proxy refused or could not forward the request. Check the proxy URL and that the proxy allows this destination.";
    }
    case "dns": {
      return "The host name does not resolve. Check the URL, DNS, or route it through a proxy or mirror.";
    }
    case "connect": {
      return "Could not connect. Check the firewall, or configure a proxy or a mirror for this host.";
    }
    case "timeout": {
      return "The server did not answer in time. Check the network path, the proxy and the mirror.";
    }
    case "unauthorized": {
      return "The server asked for credentials (401). Attach a secret to the matching mirror rule.";
    }
    case "forbidden": {
      return "The server refused access (403). Check the mirror credentials and that the account may read this path.";
    }
    case "not-found": {
      return "The file is not there (404). On a mirror, upload the artifact to the exact path shown for this URL (see the offline bundle export).";
    }
    case "checksum-mismatch": {
      return "The downloaded bytes do not match the pinned SHA-256. The file was discarded. A mirror may serve a different or modified file.";
    }
    case "size-mismatch": {
      return "The downloaded size does not match the pinned size. The file was discarded.";
    }
    case "config": {
      return "The download configuration is invalid. Check the mirror rules and the URL.";
    }
    case "aborted": {
      return "The download was cancelled.";
    }
    case "http": {
      return "The server answered with an unexpected status.";
    }
  }
}

/** A download plan: the URLs tried in order, without fetching anything. */
export const DownloadPlanSchema = z.object({
  original: z.string(),
  candidates: z.array(
    z.object({
      url: z.string(),
      mirrorRuleId: z.string().optional(),
      mirrorRuleName: z.string().optional(),
      direct: z.boolean(),
      /** Whether the mirror rule attaches credentials. */
      sendsCredentials: z.boolean(),
    }),
  ),
  proxy: z.object({
    used: z.boolean(),
    /** `host:port` of the proxy (never credentials), when one applies. */
    host: z.string().optional(),
    source: z.enum(["settings", "environment", "none"]),
  }),
  trustedCertificateCount: z.number().int(),
  allowDirectFallback: z.boolean(),
});
export type DownloadPlan = z.infer<typeof DownloadPlanSchema>;

/** The outcome of probing one candidate with a HEAD request. */
export const ProbeResultSchema = z.object({
  url: z.string(),
  mirrorRuleId: z.string().optional(),
  direct: z.boolean(),
  ok: z.boolean(),
  status: z.number().int().optional(),
  durationMs: z.number(),
  /** Set when the probe failed. */
  kind: DownloadErrorKindSchema.optional(),
  message: z.string().optional(),
  hint: z.string().optional(),
});
export type ProbeResult = z.infer<typeof ProbeResultSchema>;

export const TestDownloadResultSchema = z.object({
  plan: DownloadPlanSchema,
  probes: z.array(ProbeResultSchema),
});
export type TestDownloadResult = z.infer<typeof TestDownloadResultSchema>;
