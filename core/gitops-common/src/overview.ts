/**
 * The cross-kind rules of GitOps, written once. The GitOps file reference,
 * the docs and the AI guidance all read this, so the three never drift.
 */

export interface GitOpsOverviewSection {
  id: string;
  title: string;
  /** Markdown. */
  body: string;
  /** Optional YAML or tree sample shown under the text. */
  sample?: { language: "yaml" | "text"; code: string };
}

export const GITOPS_OVERVIEW_SECTIONS: readonly GitOpsOverviewSection[] = [
  {
    id: "how-it-works",
    title: "How GitOps sync works",
    body: [
      "You describe objects (systems, health checks, SLOs, automations) as YAML files in a Git repository. A **provider** (GitHub or GitLab) tells Checkstack which repository and which files to read. On every sync interval, or when you press *Sync now*, Checkstack reads the files, validates every document, and creates or updates the objects they describe.",
      "Each synced object remembers where it came from (its **provenance**: provider, repository, file). Objects managed from Git are **locked in the UI**: the editor shows where the definition lives, and you change it by changing the file.",
    ].join("\n\n"),
  },
  {
    id: "layout",
    title: "Repository layout and file naming",
    body: [
      "The provider's **path pattern** is a glob (for example `checkstack/**/*.yaml`). Every file that matches is read; the layout inside is up to you. Group files by team or by system, whichever helps reviews.",
      "One file may hold one or many documents. File names do not matter to Checkstack, but `<kind>-<name>.yaml` keeps pull requests easy to read.",
    ].join("\n\n"),
    sample: {
      language: "text",
      code: [
        "checkstack/",
        "  catalog/",
        "    groups.yaml            # Group documents",
        "    environments.yaml      # Environment documents",
        "    payments-api.yaml      # a System plus its health checks and SLOs",
        "  monitoring/",
        "    healthcheck-payments-http.yaml",
        "    slo-payments-availability.yaml",
        "  automations/",
        "    page-on-critical.yaml",
      ].join("\n"),
    },
  },
  {
    id: "multi-document",
    title: "Multi-document YAML",
    body: [
      "Separate documents in one file with a line that contains only `---`. Each document is validated and applied on its own; one invalid document does not stop the others, but the sync reports it as an error.",
      "Every document needs `apiVersion`, `kind` and `metadata.name`. `spec` holds the kind-specific fields and is required (use `spec: {}` when a kind has no required fields).",
    ].join("\n\n"),
    sample: {
      language: "yaml",
      code: [
        "apiVersion: checkstack.dev/v1",
        "kind: Group",
        "metadata:",
        "  name: payments",
        "  title: Payments",
        "spec: {}",
        "---",
        "apiVersion: checkstack.dev/v1",
        "kind: System",
        "metadata:",
        "  name: payments-api",
        "  title: Payments API",
        "spec:",
        "  groups:",
        "    - apiVersion: checkstack.dev/v1",
        "      kind: Group",
        "      name: payments",
      ].join("\n"),
    },
  },
  {
    id: "identity",
    title: "Names and identity",
    body: [
      "An object is identified by the **namespace** of its kind (the part of `apiVersion` before the `/`, `checkstack.dev` for Checkstack), its `kind` and `metadata.name`: lowercase letters, digits and hyphens, at most 63 characters. That combination must be unique across **all** providers, so a plugin kind with the same name in its own namespace does not collide. `metadata.title` is the display name (it defaults to the name). Renaming `metadata.name` creates a new object; the old one is then no longer in Git.",
      "`metadata.labels`, `metadata.annotations` and `metadata.tags` are free-form. A few kinds give specific labels a meaning (for example `Satellite` tags and the `Automation` run-as label); each kind page says which.",
    ].join("\n\n"),
  },
  {
    id: "references",
    title: "References and apply order",
    body: [
      "Objects point at each other with a **reference**: `{ apiVersion: checkstack.dev/v1, kind: System, name: payments-api }`. A reference names the target's `apiVersion`, `kind` and `metadata.name`, never its database id. Where an object lives is irrelevant: the target may be in another file or another repository, as long as a provider syncs it.",
      "Checkstack finds every reference in a document and applies the documents **dependencies first**, whatever the file order. A reference to something that does not exist (yet) fails that document; it is retried on the next sync, so a target synced later heals it. A cycle between documents fails the whole sync.",
    ].join("\n\n"),
  },
  {
    id: "secrets",
    title: "Secrets",
    body: [
      "Never write a credential into a manifest. Reference a secret instead with `${{ secrets.NAME }}`, where `NAME` is a secret on Settings > Secrets. Templates are resolved at sync time and only in fields that are marked secret in the schema (the field reference shows a lock). The value never appears in Git, in the UI or in the AI tools.",
      "Secret templates are rejected in `metadata`. When a referenced secret is replaced or deleted, the objects that use it are re-synced automatically.",
    ].join("\n\n"),
    sample: {
      language: "yaml",
      code: [
        "spec:",
        "  config:",
        "    url: https://api.example.com/health",
        "    headers:",
        "      Authorization: Bearer ${{ secrets.PAYMENTS_API_TOKEN }}",
      ].join("\n"),
    },
  },
  {
    id: "drift-orphans",
    title: "Sync, and what happens when a file is gone",
    body: [
      "A sync compares each document's text with what it applied last time. An unchanged document is skipped; a changed one is applied again. Git is the source of truth: the UI locks managed objects, so there is no manual drift to fix.",
      "When a document disappears from the repository, its object is listed as **no longer in Git** on *Sync status*. With deletion policy `orphan` (the default) it stays there until someone deletes it or keeps it in Checkstack (you can then edit it in the app again). With `auto` it is deleted on the next sync.",
    ].join("\n\n"),
  },
  {
    id: "versions",
    title: "Versions and stability",
    body: [
      "Every document carries `apiVersion`. The current version is `checkstack.dev/v1`; The part before the `/` is the namespace of the kind, which every reference names too. Writing a reference without `apiVersion`, or Checkstack's former domain in one, is deprecated: objects that are already synced keep working and show a warning that says what to write, and new objects are rejected. A kind keeps its shape within a version: fields are only added, never removed or narrowed. A deprecated kind or field is marked on its page with the release it was deprecated in and what replaces it, and keeps working until the next `apiVersion`.",
    ].join("\n\n"),
  },
  {
    id: "access",
    title: "Required access",
    body: [
      "Reading the GitOps file reference needs `gitops.kinds.read` (granted to everyone by default). Validating a manifest against the live registry needs the same default rule: it is an authoring aid for everyone who writes manifests, including team-scoped managers, and it only reads what `gitops.provenance.read` (also default) already shows plus whether a secret name exists, never a value. Whether a sync may then create or change an object follows that object's own access: global rules or team grants (a team grant, a creator grant, or a system the team owns). Creating providers and deciding what happens to items whose file is gone needs `gitops.provider.manage`. Syncs themselves run as the platform and need no user.",
    ].join("\n\n"),
  },
  {
    id: "editor-support",
    title: "Editor support",
    body: [
      "Every kind publishes a JSON Schema at a stable URL. Add one line at the top of a file and VS Code (with the YAML extension) validates and completes the manifest while you type. The schema `checkstack.json` accepts a document of any kind, so one modeline covers a multi-document file.",
    ].join("\n\n"),
  },
];
