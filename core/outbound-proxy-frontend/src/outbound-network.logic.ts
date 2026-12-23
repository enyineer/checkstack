import { requiredMessage } from "@checkstack/common";
import {
  MirrorRuleSchema,
  applyMirrorRule,
  type CertificateInfo,
  type MirrorRule,
} from "@checkstack/outbound-proxy-common";

/** A starting point for a mirror rule: the common corporate setups. */
export interface MirrorPreset {
  id: string;
  title: string;
  description: string;
  match: string;
  replaceWith: string;
  credentialsScheme: "basic" | "bearer";
}

export const MIRROR_PRESETS: readonly MirrorPreset[] = [
  {
    id: "artifactory-github",
    title: "GitHub releases via Artifactory",
    description:
      "A generic remote repository in Artifactory that proxies github.com.",
    match: "https://github.com",
    replaceWith: "https://artifactory.example.com/artifactory/github-remote",
    credentialsScheme: "bearer",
  },
  {
    id: "nexus-github",
    title: "GitHub releases via Nexus",
    description: "A raw (proxy) repository in Nexus that proxies github.com.",
    match: "https://github.com",
    replaceWith: "https://nexus.example.com/repository/github-proxy",
    credentialsScheme: "basic",
  },
  {
    id: "artifactory-huggingface",
    title: "Hugging Face via Artifactory",
    description:
      "A generic remote repository in Artifactory that proxies huggingface.co.",
    match: "https://huggingface.co",
    replaceWith:
      "https://artifactory.example.com/artifactory/huggingface-remote",
    credentialsScheme: "bearer",
  },
  {
    id: "nexus-huggingface",
    title: "Hugging Face via Nexus",
    description:
      "A raw (proxy) repository in Nexus that proxies huggingface.co.",
    match: "https://huggingface.co",
    replaceWith: "https://nexus.example.com/repository/huggingface-proxy",
    credentialsScheme: "basic",
  },
];

/** A fresh id for a rule or certificate (client-side, unique within the list). */
export function newItemId(): string {
  return crypto.randomUUID().replaceAll("-", "").slice(0, 12);
}

/** A blank rule, or one seeded from a preset. */
export function newMirrorRule({
  preset,
}: { preset?: MirrorPreset } = {}): MirrorRule {
  return {
    id: newItemId(),
    name: preset?.title ?? "",
    enabled: true,
    match: preset?.match ?? "",
    replaceWith: preset?.replaceWith ?? "",
    credentialsScheme: preset?.credentialsScheme ?? "basic",
  };
}

/** What is wrong with a rule (empty list when it can be saved). */
export function mirrorRuleIssues({ rule }: { rule: MirrorRule }): {
  match?: string;
  replaceWith?: string;
} {
  const result = MirrorRuleSchema.safeParse(rule);
  if (result.success) return {};
  const issues: { match?: string; replaceWith?: string } = {};
  for (const issue of result.error.issues) {
    const key = issue.path[0];
    if (key === "match" && issues.match === undefined) {
      issues.match =
        rule.match.trim() === ""
          ? requiredMessage({ field: "the URL prefix to match" })
          : issue.message;
    }
    if (key === "replaceWith" && issues.replaceWith === undefined) {
      issues.replaceWith =
        rule.replaceWith.trim() === ""
          ? requiredMessage({ field: "the mirror URL prefix" })
          : issue.message;
    }
  }
  return issues;
}

/**
 * The ids of rules that can never apply: an earlier ENABLED rule matches
 * every URL they match (the same prefix, or a shorter prefix of it).
 */
export function shadowedRuleIds({
  rules,
}: {
  rules: readonly MirrorRule[];
}): Set<string> {
  const shadowed = new Set<string>();
  const earlier: MirrorRule[] = [];
  for (const rule of rules) {
    if (rule.enabled && mirrorRuleIssues({ rule }).match === undefined) {
      const probe = trimTrailingSlashes({ text: rule.match });
      if (
        earlier.some(
          (before) =>
            applyMirrorRule({ url: probe, rule: before }) !== undefined,
        )
      ) {
        shadowed.add(rule.id);
      }
      earlier.push(rule);
    }
  }
  return shadowed;
}

function trimTrailingSlashes({ text }: { text: string }): string {
  let end = text.length;
  while (end > 0 && text[end - 1] === "/") end -= 1;
  return text.slice(0, end);
}

/** Whether two rule lists are the same (order matters). */
export function sameRules({
  a,
  b,
}: {
  a: readonly MirrorRule[];
  b: readonly MirrorRule[];
}): boolean {
  return JSON.stringify(a) === JSON.stringify(b);
}

/** How a certificate's validity reads in the UI. */
export function validityLabel({ info }: { info: CertificateInfo }): {
  text: string;
  tone: "ok" | "warning" | "error";
} {
  switch (info.validity) {
    case "expired": {
      return {
        text: `Expired ${Math.abs(info.daysRemaining)} days ago`,
        tone: "error",
      };
    }
    case "not-yet-valid": {
      return { text: "Not valid yet", tone: "error" };
    }
    case "expiring-soon": {
      return {
        text:
          info.daysRemaining <= 0
            ? "Expires today"
            : `Expires in ${info.daysRemaining} days`,
        tone: "warning",
      };
    }
    case "valid": {
      return { text: `Valid until ${info.notAfter.slice(0, 10)}`, tone: "ok" };
    }
  }
}

/** The first common name of a subject (`CN=Corp Root CA, O=...`), else the subject. */
export function suggestedCertificateName({
  subject,
}: {
  subject: string;
}): string {
  const cn = /(?:^|,\s*)CN=([^,]+)/.exec(subject)?.[1]?.trim();
  return (cn ?? subject).slice(0, 100);
}

/** Certificates that need attention: expired, not yet valid, or expiring soon. */
export function certificatesNeedingAttention({
  infos,
}: {
  infos: ReadonlyArray<CertificateInfo | undefined>;
}): { expired: number; expiringSoon: number } {
  let expired = 0;
  let expiringSoon = 0;
  for (const info of infos) {
    if (info === undefined) continue;
    if (info.validity === "expired" || info.validity === "not-yet-valid")
      expired += 1;
    if (info.validity === "expiring-soon") expiringSoon += 1;
  }
  return { expired, expiringSoon };
}

/** "1 certificate" / "3 certificates". */
export function certificateCountLabel({ count }: { count: number }): string {
  return count === 1
    ? "1 certificate"
    : [String(count), "certificates"].join(" ");
}

/** Save a text as a file in the browser. */
export function downloadTextFile({
  filename,
  text,
  type,
}: {
  filename: string;
  text: string;
  type: string;
}): void {
  const url = URL.createObjectURL(new Blob([text], { type }));
  const link = document.createElement("a");
  link.href = url;
  link.download = filename;
  document.body.append(link);
  link.click();
  link.remove();
  URL.revokeObjectURL(url);
}

/** A file size people read: "412 KB", "18.2 MB". Never rounds a small file down to "0 MB". */
export function formatFileSize({ bytes }: { bytes: number }): string {
  if (!Number.isFinite(bytes) || bytes < 0) return "0 B";
  if (bytes < 1024) return `${bytes} B`;
  const units = ["KB", "MB", "GB"] as const;
  let value = bytes / 1024;
  let unit = 0;
  while (value >= 1024 && unit < units.length - 1) {
    value /= 1024;
    unit += 1;
  }
  const rounded = value >= 100 ? Math.round(value) : Math.round(value * 10) / 10;
  return `${rounded} ${units[unit]}`;
}
