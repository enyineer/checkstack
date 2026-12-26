import {
  resolveOptionalText,
  resolveText,
  type Text,
} from "@checkstack/common";
import type { KindDocs, KindExtensionDocs } from "@checkstack/gitops-common";

/**
 * The docs a plugin attaches to a kind when it registers it. Every sentence a
 * person reads is a {@link Text} (a plain English string is always valid, a
 * `MessageRef` makes it translatable); the YAML examples are data and stay
 * strings. The registry resolves it into the served `KindDocs` shape.
 */
export interface KindDocsInput {
  /** One sentence: what the kind represents. */
  summary: Text;
  /** What the kind represents and how it relates to the rest of the platform (markdown). */
  description: Text;
  /** When to declare this kind, and when not to (markdown). */
  whenToUse?: Text;
  /** Complete, valid manifests. The first one is the canonical full example. */
  examples: ReadonlyArray<{
    title: Text;
    description?: Text;
    yaml: string;
  }>;
  /** The smallest valid manifest of the kind. */
  minimalExample: string;
  references?: ReadonlyArray<{
    field: string;
    kind: string;
    description: Text;
  }>;
  /** Kinds that must exist (synced earlier or in the same sync) first. */
  dependsOn?: readonly string[];
  /** How secrets are referenced in this kind (markdown). */
  secrets?: Text;
  onApply?: { create?: Text; update?: Text; delete?: Text };
  /** Gotchas worth knowing before writing the file (markdown, one per item). */
  notes?: readonly Text[];
  deprecated?: { since: string; use?: string; message?: Text };
}

/** The docs of a kind extension (a namespace under `spec`). */
export interface KindExtensionDocsInput {
  summary: Text;
  description: Text;
  /** A complete manifest of the extended kind that uses the extension namespace. */
  example: string;
  references?: KindDocsInput["references"];
  notes?: readonly Text[];
  deprecated?: KindDocsInput["deprecated"];
}

function resolveReferences({
  references,
}: {
  references: KindDocsInput["references"];
}): KindDocs["references"] {
  return references?.map((reference) => ({
    ...reference,
    description: resolveText(reference.description),
  }));
}

function resolveDeprecated({
  deprecated,
}: {
  deprecated: KindDocsInput["deprecated"];
}): KindDocs["deprecated"] {
  if (!deprecated) return undefined;
  const message = resolveOptionalText(deprecated.message);
  return {
    since: deprecated.since,
    ...(deprecated.use === undefined ? {} : { use: deprecated.use }),
    ...(message === undefined ? {} : { message }),
  };
}

/** Resolve a kind's registered docs into the served (plain string) shape. */
export function resolveKindDocs({ docs }: { docs: KindDocsInput }): KindDocs {
  const whenToUse = resolveOptionalText(docs.whenToUse);
  const secrets = resolveOptionalText(docs.secrets);
  const onApply = docs.onApply
    ? {
        ...(docs.onApply.create === undefined
          ? {}
          : { create: resolveText(docs.onApply.create) }),
        ...(docs.onApply.update === undefined
          ? {}
          : { update: resolveText(docs.onApply.update) }),
        ...(docs.onApply.delete === undefined
          ? {}
          : { delete: resolveText(docs.onApply.delete) }),
      }
    : undefined;
  return {
    summary: resolveText(docs.summary),
    description: resolveText(docs.description),
    ...(whenToUse === undefined ? {} : { whenToUse }),
    examples: docs.examples.map((example) => {
      const description = resolveOptionalText(example.description);
      return {
        title: resolveText(example.title),
        yaml: example.yaml,
        ...(description === undefined ? {} : { description }),
      };
    }),
    minimalExample: docs.minimalExample,
    ...(docs.references === undefined
      ? {}
      : { references: resolveReferences({ references: docs.references }) }),
    ...(docs.dependsOn === undefined ? {} : { dependsOn: [...docs.dependsOn] }),
    ...(secrets === undefined ? {} : { secrets }),
    ...(onApply === undefined ? {} : { onApply }),
    ...(docs.notes === undefined
      ? {}
      : { notes: docs.notes.map((note) => resolveText(note)) }),
    ...(docs.deprecated === undefined
      ? {}
      : { deprecated: resolveDeprecated({ deprecated: docs.deprecated }) }),
  };
}

/** Resolve an extension's registered docs into the served shape. */
export function resolveKindExtensionDocs({
  docs,
}: {
  docs: KindExtensionDocsInput;
}): KindExtensionDocs {
  return {
    summary: resolveText(docs.summary),
    description: resolveText(docs.description),
    example: docs.example,
    ...(docs.references === undefined
      ? {}
      : { references: resolveReferences({ references: docs.references }) }),
    ...(docs.notes === undefined
      ? {}
      : { notes: docs.notes.map((note) => resolveText(note)) }),
    ...(docs.deprecated === undefined
      ? {}
      : { deprecated: resolveDeprecated({ deprecated: docs.deprecated }) }),
  };
}
