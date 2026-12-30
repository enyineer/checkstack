---
title: GitOps
description: Express your catalog and health checks as YAML in a Git repository. Checkstack reconciles the live state to match the files on each sync.
---

GitOps in Checkstack lets you express the things you would otherwise click through the UI (systems, groups, health checks, satellites, SLOs, ...) as YAML files in a Git repository. Checkstack reads the repo on a schedule (or on demand), parses every descriptor, and reconciles the live database to match. Changes flow through pull requests; the platform reflects what is in `main`.

## The promise

Run your monitoring as code. Specifically:

- **Pull requests for catalog changes.** Adding a new system, changing a health check interval, or renaming a group becomes a diff in version control.
- **Reproducible environments.** Spin up a fresh Checkstack instance, point it at the same repo, and the catalog rebuilds itself.
- **Audit trail by default.** Git history is the audit log for every change, complete with author and review.
- **No hand-clicking for repetitive work.** Generate descriptors from a template if you have hundreds of similar systems.

You can mix GitOps-managed and UI-managed resources in the same instance. Anything not declared in YAML stays exactly as you left it in the UI.

## The shape of a descriptor

Every YAML descriptor uses a Kubernetes-style envelope:

```yaml
apiVersion: checkstack.dev/v1
kind: System
metadata:
  name: payment-api           # url-safe id, lowercase + hyphens
  title: Payment API          # optional display name
  description: Public API for taking payments
  labels:                     # optional key/value filters
    team: payments
  tags:                       # optional string tags
    - tier-1
spec:                         # the fields of the kind; {} when you set none
  fields:                     # your own fields, {{ system.metadata.tier }} in templates
    tier: "1"
```

You write one descriptor per resource. They can live in one big file, in per-resource files, in per-team subdirectories, whatever shape your repo prefers. The reconciler walks every YAML file it finds.

### Namespaces and identity

The part of `apiVersion` before the `/` is the **namespace** of a kind: `checkstack.dev` for the kinds that come with Checkstack, a domain of its own for the kinds of a third-party plugin. An object is identified by namespace, `kind` and `metadata.name`. The version after the `/` is not part of it. So a plugin's `acme.com/v1` kind `System` named `shop` and your `checkstack.dev/v1` System `shop` are two objects, each with its own sync state and history.

The same applies to [references](#references-to-other-files): a reference always names the `apiVersion` of its target.

### Deprecated spelling

Before 1.0, Checkstack's `apiVersion` was `checkstack.io/v1` (or `checkstack.io/v1alpha1`), and a reference had no `apiVersion`. That spelling is deprecated.

```yaml partial
# Deprecated
apiVersion: checkstack.io/v1alpha1
kind: SLO
metadata:
  name: payments-availability
spec:
  systemRef:
    kind: System
    name: payments-api
  target: 99.9
  windowDays: 30
```

```yaml
# Current
apiVersion: checkstack.dev/v1
kind: SLO
metadata:
  name: payments-availability
spec:
  systemRef:
    apiVersion: checkstack.dev/v1
    kind: System
    name: payments-api
  target: 99.9
  windowDays: 30
```

- **Files you already sync keep working.** The object is applied as before and carries a warning on its sync status that names each place and what to write instead. You do not need to change anything to upgrade.
- **New objects must use the current form.** A sync, **Validate YAML** and the AI tools reject a new object written the old way, and list every place at once.
- **Moving a file is permanent.** After an object has synced in the current form, the old spelling is rejected for it too. The object stays as it was; fix the file to continue.

## Which kinds are supported

The built-in kinds at the time of writing:

| Kind | Owner plugin | What it declares |
|------|---------------|------------------|
| `System` | catalog | A catalog system, its group and environment memberships, plus extended health check, dependency and anomaly fields. |
| `Group` | catalog | A catalog group. Systems join it through `System.groups`. |
| `Environment` | catalog | An environment (production, staging, ...) with its custom fields. |
| `Healthcheck` | healthcheck | A health-check configuration. |
| `SLO` | slo | A service-level objective. |
| `Satellite` | satellite | A registered satellite agent. |
| `Automation` | automation | An automation: its triggers, conditions and actions. |

Plugins can register additional kinds (or extend the built-in ones). For the full YAML schema of every kind, including extension fields and examples, see [GitOps kind reference](/checkstack/user-guide/reference/gitops-kinds/).

## Workflow

The typical loop:

```text
   +-----------------+            +---------------------+
   |  Edit YAML in   |  git push  |   Your Git repo     |
   |  your repo      | ---------> |   (main branch)     |
   +-----------------+            +---------------------+
                                            |
                                            v
                              +-----------------------------+
                              |  Checkstack provider polls  |
                              |  (or "Trigger sync" in the  |
                              |  provider list)             |
                              +-----------------------------+
                                            |
                                            v
                              +-----------------------------+
                              |   parse + validate every    |
                              |   descriptor (envelope +    |
                              |   spec schema)              |
                              +-----------------------------+
                                            |
                                            v
                              +-----------------------------+
                              |  topo-sort by entity refs   |
                              |  reconcile in dependency    |
                              |  order                      |
                              +-----------------------------+
                                            |
                                            v
                              +-----------------------------+
                              |  live state now matches     |
                              |  the file tree              |
                              +-----------------------------+
```

Deletions work the same way: removing a descriptor from the repo flags the corresponding live resource for cleanup on the next sync.

Nothing is removed while Checkstack cannot see the whole picture. When a repository or a file cannot be read, or a Checkstack file is not valid YAML, the sync applies everything else, keeps every object, and shows what is wrong as the provider's sync error.

A GitHub repository can be so large that GitHub does not list all its files at once. Checkstack then reads it folder by folder, with up to 100 requests per repository and sync. If the sync error says that the list was cut off, start the path pattern with the folder of your descriptors, for example `.checkstack/**/*.yaml`: only folders that can hold a match are read. GitHub does not send files over 100 MB, so keep the path pattern away from them.

Keep every descriptor file under 1 MB. Checkstack does not apply a larger one: the sync error names it, and nothing is removed until you split it into smaller files. A large file that has nothing to do with Checkstack, such as an API description, is skipped and holds nothing back.

> [!IMPORTANT]
> Only resources Checkstack created from a GitOps sync are managed in Git. Removing a YAML file does not delete a hand-created resource with the same name. The reconciler tracks provenance per resource.

Some parts of a descriptor come from plugins. When the plugin for a section is not installed, the sync applies the rest, shows a warning on the object that the section is not applied, and applies it once you install the plugin. When the plugin for a whole kind is not installed, Checkstack does not delete its objects: they stay listed as orphaned until you install the plugin again.

An object that could not be synced is named in the provider's sync error.

## Secrets

Sensitive values do not live in YAML. Use the `${{ secrets.NAME }}` template syntax to reference a secret stored in Checkstack's secret store:

```yaml partial
spec:
  config:
    password: "${{ secrets.payment-db-password }}"
    connectionString: "postgres://user:${{ secrets.DB_PASS }}@host/db"
```

The reconciler resolves these only in fields the registering plugin marked as secret. That means a secret reference accidentally placed in `metadata.title` will not get expanded and leak. When you replace a secret, every entity referencing it is flagged for re-reconciliation on the next sync.

Secrets are managed centrally in **Settings > Organization > Secrets** (the platform-wide secret store, which also shows which GitOps files reference each secret), and the same `${{ secrets.NAME }}` references work everywhere, not just in GitOps. By default they are encrypted at rest with your `ENCRYPTION_MASTER_KEY`; an external backend (HashiCorp Vault) can be selected instead. See the [Secrets platform](/checkstack/developer-guide/backend/secrets/) reference for the full model.

## Providers

A **provider** is the source of the YAML files. Checkstack ships with GitHub and GitLab providers; the same code path handles `github.com` and self-hosted GitHub Enterprise, and `gitlab.com` and self-hosted GitLab. Each provider configuration carries:

- The repository URL.
- An access token or app credentials.
- The branch to track.
- The directory path to scan.
- The sync frequency.

Multiple providers can coexist in one Checkstack instance; you can have a Payments team repo and a Platform team repo each reconciled independently.

Each object belongs to exactly one provider. If a second repository declares an object with the same kind and name, that document fails to sync with a conflict error that names the repository and file that already manage it. The second repository never changes or deletes the first one's object. The first sync of a new object claims its name before creating it, so a slow or failed create never lets another repository create a duplicate; the claim shows as an error with "Claimed by this provider" until a sync creates the object. Declare each object in one repository, or rename one of them. The same goes for one provider that reads many files: the object keeps following the file it already comes from, and the sync error names the other file. While that file cannot be read or has a mistake in it, the object stays as it is and no other file takes it over. Two syncs of the same provider never run at the same time, even across several Checkstack instances.

If you delete a provider, its objects stay in Checkstack and you can edit them there. When you add the same repository again, its files continue with those objects instead of creating them a second time. This works for providers deleted with version 1.0 or later.

GitOps writes behave exactly like changes made in the UI or the API: the same validation, automation triggers, notifications and cleanup of dependent data apply.

## References to other files

Use Kubernetes-style structured references to link descriptors together:

```yaml
spec:
  healthchecks:
    - ref:
        apiVersion: checkstack.dev/v1
        kind: Healthcheck
        name: payment-db-check
```

A reference names the `apiVersion`, the `kind` and the `metadata.name` of its target, for Checkstack's kinds too. It must name the kind the field expects: a health check reference where a system is expected is rejected when the file is validated.

The reconciler builds a dependency graph from these refs and visits descriptors in topological order, so by the time `payment-api` is reconciled, `payment-db-check` already exists.

### References across repositories

A reference resolves to the object whatever repository manages it, so one repository can use what another declares: a team's system can join a group, use an environment or assign a health check that the platform repository owns. This is deliberate, for shared groups, environments and checks.

A link is always declared on the referencing object (a system lists its groups, environments, health checks and dependencies; an SLO names its system), and each sync changes only the links of the objects its own repository manages. So the owning repository's syncs never remove a link another repository declared, and another repository can never change the links of an object it does not manage. To keep other repositories from linking to an object, do not share it: give each team its own group or environment.

## UI vs YAML in practice

A few honest trade-offs:

- **First-pass setup is faster in the UI.** Click through, get the shape right, and you have something running.
- **Steady-state management is faster in YAML.** Bulk renames, recurring patterns, and reviewing changes is much nicer through pull requests.
- **Drift is real.** A resource that is managed in Git is read-only in the UI, over the API and for the assistant: change its file instead. A system that is managed in Git also has its dependencies and its anomaly settings there. Decide which resources are GitOps-managed and stick to that.

> [!TIP]
> A reasonable hybrid: declare systems, groups, and health checks in YAML. Leave incidents, maintenances, and team membership in the UI. The former are "long-lived configuration"; the latter are "operational reality" that change too often for git review.

## UI tour

| Where to go | What you do there |
|-------------|-------------------|
| **Settings > Organization > GitOps > Providers** (`/settings/gitops/providers`) | Connect a Git repo, set the branch and path. |
| **Settings > Organization > Secrets** (`/settings/secrets`) | Manage the secrets that `${{ secrets.NAME }}` references resolve to (platform-wide). |
| **Settings > Organization > GitOps > Sync status** (`/settings/gitops/status`) | See which resources are GitOps-managed and their last sync status. |
| **Sync now** button | Trigger an immediate reconciliation outside the schedule. |

The sync status and history of an object are shown only to people who can see that object, or who can view the GitOps providers.

Each managed entity also keeps a short sync history: when it was created, updated or deleted from the repository, and which syncs failed. Unchanged resyncs are not recorded. A system's recent changes on its system page include these syncs.

## Where to go next

- **Hands-on.** Walk through [GitOps quickstart](/checkstack/user-guide/guides/gitops-quickstart/).
- **YAML schema.** See [GitOps kind reference](/checkstack/user-guide/reference/gitops-kinds/) for every field of every kind.
- **Custom kinds.** Plugin authors can register their own kinds; see [GitOps entity kinds](/checkstack/developer-guide/backend/gitops/entity-kinds/).
