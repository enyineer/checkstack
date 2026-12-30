import type { AiGuidanceSection } from "@checkstack/ai-backend-api";

/**
 * How to write GitOps manifest files well: discover -> read -> draft ->
 * validate -> commit. Contributed through `aiGuidanceExtensionPoint`, so it
 * reaches the system prompt and the MCP instructions only for a principal who
 * can read the kind registry.
 */
export const WRITING_GITOPS_FILES_INSTRUCTION =
  "To write a GitOps manifest file (YAML that a repository sync turns into " +
  "systems, health checks, SLOs and more), work in this order. " +
  "1. Discover: {{tool:gitops.listKinds}} lists the kinds with a one-line " +
  "summary, the kinds each depends on and the extension namespaces. " +
  "2. Read: {{tool:gitops.getKind}} returns one kind in full: what it is, " +
  "when to use it, a complete and a minimal example, the JSON Schema of " +
  "metadata and spec, how its references resolve and what a sync does with " +
  "it. Start from its minimal example and grow it; do not invent fields. A " +
  "polymorphic field (a health check strategy config, an automation action " +
  "config) lists variants; read one with {{tool:gitops.getKindVariant}}. " +
  "3. Draft the file, then 4. Validate with {{tool:gitops.validateManifest}}: " +
  "it applies the same rules as a real sync, returns EVERY problem at once " +
  "(document, path, message, fix), and shows what a sync would do (create, " +
  "update, unchanged), which references resolve and the apply order. Fix all " +
  "issues and validate again until it is valid, including the warnings: a " +
  "warning means a sync would silently ignore a field. Never commit a draft " +
  "you have not validated. " +
  "Rules that apply to every kind: each document needs apiVersion, kind, " +
  "metadata.name and spec (spec: {} when a kind has no fields); write " +
  "apiVersion: checkstack.dev/v1 for Checkstack's kinds (the part before the " +
  "/ is the namespace of the kind; a plugin's kind uses its own, as " +
  "{{tool:gitops.listKinds}} shows it). Any other spelling of " +
  "Checkstack's domain is deprecated and rejected for a new object. Several " +
  "documents go in one file separated by a line with only ---. " +
  "metadata.name (lowercase letters, digits, hyphens, at most 63) together " +
  "with the namespace and kind is the identity of an object and must be " +
  "unique; renaming it creates a new object and orphans the old one. " +
  "Reference another object with { apiVersion, kind, name }: apiVersion is " +
  "the target's (checkstack.dev/v1 for Checkstack's kinds) and is always " +
  "required, name is its metadata.name, never a database id; the " +
  "target may live in another file, and a sync applies dependencies first. " +
  "Never write a credential into a file: reference a secret with " +
  "${{ secrets.NAME }} in a field the schema marks as secret, and only in " +
  "spec, never in metadata; check the name exists with " +
  "{{tool:secrets.listSecretNames}}. Objects managed from Git are locked in " +
  "the UI, so change the file, not the object. Common mistakes: a missing " +
  "spec, a reference to an object that is not synced yet, a typo in a field " +
  "name (reported as a warning), and putting a display name in " +
  "metadata.name instead of metadata.title. To make editors validate the " +
  "file as you type, add the modeline from the registry's Editor support " +
  "section: # yaml-language-server: $schema=<instance>/api/gitops/v1/schemas/<Kind>.json " +
  "(<namespace>/<Kind>.json for a plugin's kind; checkstack.json accepts " +
  "any kind). A deprecated-spelling warning from the validator on an object " +
  "that already exists is fixed by writing the current form.";

/** The tools whose availability makes the GitOps authoring playbook relevant. */
export const WRITING_GITOPS_FILES_TOOLS = [
  "gitops.listKinds",
  "gitops.getKind",
  "gitops.validateManifest",
];

/** Guidance sections the GitOps plugin contributes. */
export function buildGitopsGuidance(): AiGuidanceSection[] {
  return [
    {
      id: "writing-files",
      label: "Writing GitOps files",
      body: WRITING_GITOPS_FILES_INSTRUCTION,
      tools: WRITING_GITOPS_FILES_TOOLS,
    },
  ];
}
