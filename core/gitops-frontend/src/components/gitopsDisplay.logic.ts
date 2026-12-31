import { CHECKSTACK_NAMESPACE } from "@checkstack/gitops-common";
import type {
  Provenance,
  ProvenanceStatus,
} from "@checkstack/gitops-common";

type DeletionPolicy = "orphan" | "auto";

/** What a provider does with items whose source file disappeared, in words. */
export function deletionPolicyLabel({
  policy,
}: {
  policy: DeletionPolicy | string;
}): string {
  return policy === "auto" ? "Delete removed items" : "Keep removed items";
}

/** A sync status as a capitalized phrase, as the list names it. */
export function provenanceStatusLabel({
  status,
}: {
  status: ProvenanceStatus;
}): string {
  switch (status) {
    case "synced": {
      return "Synced";
    }
    case "error": {
      return "Error";
    }
    case "orphaned": {
      return "No longer in Git";
    }
  }
}

/**
 * A kind name in words: `Healthcheck` and `HealthCheck` are "Health check". A
 * kind that is a single word stays as written ("System"). A kind outside
 * Checkstack's namespace names it, "System (acme.com)", so it cannot be taken
 * for ours.
 */
export function kindLabel({
  kind,
  namespace = CHECKSTACK_NAMESPACE,
}: {
  kind: string;
  namespace?: string;
}): string {
  const words = kind.replaceAll(/([a-z0-9])([A-Z])/g, "$1 $2").replace(/([a-z])check$/, "$1 check").split(" ");
  const [first = "", ...rest] = words;
  const label = [first, ...rest.map((word) => word.toLowerCase())].join(" ");
  return namespace === CHECKSTACK_NAMESPACE ? label : `${label} (${namespace})`;
}

/**
 * The name a synced entry is listed under: the manifest's own title when it has
 * one, else its manifest name. The kind is shown separately as a badge, never
 * as a `Kind/` prefix of the name.
 */
export function entityDisplayName({
  entityName,
  entityTitle,
}: Pick<Provenance, "entityName"> & { entityTitle?: string | null }): string {
  return entityTitle && entityTitle.trim() !== "" ? entityTitle : entityName;
}
