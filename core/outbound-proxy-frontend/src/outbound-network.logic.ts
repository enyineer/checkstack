import { countLabel, requiredMessage } from "@checkstack/common";
import {
  MirrorRuleSchema,
  applyMirrorRule,
  type CertificateInfo,
  type MirrorRule,
  type OfflineArtifact,
} from "@checkstack/outbound-proxy-common";
import { formatBytes, formatDate } from "@checkstack/ui";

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
          ? requiredMessage({ field: "the start of the original address" })
          : issue.message;
    }
    if (key === "replaceWith" && issues.replaceWith === undefined) {
      issues.replaceWith =
        rule.replaceWith.trim() === ""
          ? requiredMessage({ field: "the address of your mirror" })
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
      return { text: `Valid until ${formatDate(info.notAfter)}`, tone: "ok" };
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
  return countLabel({ count, singular: "certificate" });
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

/** The files of one group ("Kokoro") of the offline bundle. */
export interface OfflineGroup {
  key: string;
  title: string;
  files: OfflineArtifact[];
}

/** The offline bundle by what the files belong to, in the order they are listed. */
export function offlineGroups({
  artifacts,
}: {
  artifacts: readonly OfflineArtifact[];
}): OfflineGroup[] {
  const groups = new Map<string, OfflineGroup>();
  for (const artifact of artifacts) {
    const title = artifact.group ?? artifact.ownerLabel;
    const key = `${artifact.owner}/${title}`;
    const group = groups.get(key) ?? { key, title, files: [] };
    group.files.push(artifact);
    groups.set(key, group);
  }
  return [...groups.values()].toSorted((a, b) =>
    a.title.localeCompare(b.title),
  );
}

/** "24 files, 101 MB, Apache-2.0": what a group holds, its size and licenses. */
export function offlineGroupSummary({
  files,
}: {
  files: readonly OfflineArtifact[];
}): string {
  const bytes = files.reduce((sum, file) => sum + file.size, 0);
  const licenses = [...new Set(files.map((file) => file.license))];
  return [
    countLabel({ count: files.length, singular: "file" }),
    formatBytes(bytes),
    ...licenses,
  ].join(", ");
}

const OS_NAMES: Record<string, string> = {
  linux: "Linux",
  darwin: "macOS",
  win32: "Windows",
};
const PROCESSOR_NAMES: Record<string, string> = {
  x64: "Intel/AMD",
  arm64: "ARM",
};

/** "linux-x64" as people say it: "Linux, Intel/AMD". */
export function platformLabel({ platform }: { platform: string }): string {
  const [os = "", processor = ""] = platform.split("-");
  return [OS_NAMES[os] ?? os, PROCESSOR_NAMES[processor] ?? processor]
    .filter((part) => part !== "")
    .join(", ");
}

/** What stands behind a file's title: its platform (when it has one), size and license. */
export function offlineFileText({
  artifact,
}: {
  artifact: OfflineArtifact;
}): string {
  return [
    ...(artifact.platform === undefined
      ? []
      : [platformLabel({ platform: artifact.platform })]),
    formatBytes(artifact.size),
    artifact.license,
  ].join(", ");
}
