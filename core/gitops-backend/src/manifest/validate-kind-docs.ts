import type { InternalEntityKindRegistry } from "../kind-registry";
import { validateManifest } from "./validate-manifest";

export interface KindDocsProblem {
  kind: string;
  /** Which example: "example", "minimal", or "extension:<namespace>". */
  source: string;
  message: string;
}

/**
 * Prove that every example a kind (and its extensions) documents is a valid
 * manifest under the registry's real rules. Used by tests: documentation that
 * does not validate is a bug. Provenance is empty and secrets "exist", so the
 * only references allowed to stay unresolved are those the docs declare
 * (`dependsOn` and the documented `references`).
 *
 * Problems reported: any error issue, any unknown-field warning (a documented
 * example with a misspelled field), and a kind without docs when
 * `requireDocs` is set.
 */
export async function validateKindDocs({
  kindRegistry,
  requireDocs = false,
}: {
  kindRegistry: InternalEntityKindRegistry;
  requireDocs?: boolean;
}): Promise<KindDocsProblem[]> {
  const problems: KindDocsProblem[] = [];

  for (const description of kindRegistry.describeKinds()) {
    const { kind, docs } = description;
    if (!docs) {
      if (requireDocs) {
        problems.push({
          kind,
          source: "docs",
          message: "The kind has no docs.",
        });
      }
      continue;
    }

    const allowedMissing = new Set<string>(docs.dependsOn);
    for (const reference of docs.references ?? []) {
      allowedMissing.add(reference.kind);
    }
    for (const extension of description.extensions) {
      for (const reference of extension.docs?.references ?? []) {
        allowedMissing.add(reference.kind);
      }
    }

    const samples: Array<{ source: string; yaml: string }> = [
      ...docs.examples.map((example, index) => ({
        source: `example[${index}]`,
        yaml: example.yaml,
      })),
      { source: "minimal", yaml: docs.minimalExample },
      ...description.extensions.flatMap((extension) =>
        extension.docs
          ? [
              {
                source: `extension:${extension.namespace}`,
                yaml: extension.docs.example,
              },
            ]
          : [],
      ),
    ];

    for (const sample of samples) {
      const result = await validateManifest({
        content: sample.yaml,
        kindRegistry,
        lookupProvenance: async () => [],
        lookupDetached: async () => [],
        secretExists: async () => true,
      });
      const issues = [
        ...result.issues,
        ...result.documents.flatMap((document) => document.issues),
      ];
      for (const found of issues) {
        if (found.code === "reference-unresolved") {
          const refKind = result.documents
            .flatMap((document) => document.references)
            .find((reference) => reference.path === found.path)?.kind;
          if (refKind !== undefined && allowedMissing.has(refKind)) continue;
        }
        if (found.severity === "warning" && found.code !== "unknown-field") {
          continue;
        }
        problems.push({
          kind,
          source: sample.source,
          message: `${found.code} at ${found.path || "(document)"}: ${found.message}`,
        });
      }
    }
  }

  return problems;
}
