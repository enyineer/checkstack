import { GIT_MANAGED_LABEL, type Provenance } from "@checkstack/gitops-common";

/**
 * An entity ref of a catalog, `component:default/ledger-service`: what an
 * import from Backstage stores as the file path. The repository of such an
 * entry is only the host of the Backstage app, which can have any name.
 */
const ENTITY_REF = /^[A-Za-z]+:[^/]+\/(?<name>[^/]+)$/;

export interface ProvenanceOrigin {
  fromBackstage: boolean;
  /** The heading of the lock. */
  title: string;
  /** Where it can be changed. */
  hint: string;
  /** The text of the link to the source. */
  linkText: string;
  /** Where the file lives; undefined for Backstage, whose ref nobody reads. */
  location: string | undefined;
}

/** What the lock of a managed thing says, by where the thing comes from. */
export function provenanceOrigin({
  provenance: { repository, filePath },
}: {
  provenance: Pick<Provenance, "repository" | "filePath">;
}): ProvenanceOrigin {
  // `component:default/ledger-service` reads as its own name, never as a ref.
  const entityName = ENTITY_REF.exec(filePath)?.groups?.name;
  if (entityName !== undefined) {
    return {
      fromBackstage: true,
      title: `Imported from Backstage: ${entityName}`,
      hint: "Change it in Backstage.",
      linkText: "Open in Backstage",
      location: undefined,
    };
  }
  return {
    fromBackstage: false,
    title: GIT_MANAGED_LABEL,
    hint: "Change it in the repository.",
    linkText: "Open the file",
    location: `${repository}/${filePath}`,
  };
}
