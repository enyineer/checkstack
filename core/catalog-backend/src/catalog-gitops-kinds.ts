import { z } from "zod";
import {
  CreateEnvironmentSchema,
  CreateGroupInputSchema,
  CreateSystemInputSchema,
  catalogAccess,
} from "@checkstack/catalog-common";
import { CHECKSTACK_API_VERSION, toGitOpsSpec, entityRefTo, type KindDocs, type KindExtensionDocs } from "@checkstack/gitops-common";
import { type EntityKindDefinition, type EntityKindExtensionDefinition } from "@checkstack/gitops-backend-api";

/**
 * The schema and documentation of the catalog's GitOps kinds, in one place.
 * `index.ts` adds the reconcile logic and registers them; the repository-wide
 * kind-docs test registers them with no-op reconcilers to prove every example
 * validates against the real schema.
 */

const FIELDS_DESCRIPTION =
  "Free-form custom fields (key/value pairs). They surface in health check config templating as {{ system.metadata.<key> }} (environments: {{ environment.<key> }}). Replaces the whole field set on every sync; omit it to clear all fields.";

const entityRefsSchema = (target: string) =>
  z
    .array(entityRefTo({ kind: target }))
    .optional()
    .describe(
      `References to ${target} objects, each as { apiVersion: ${CHECKSTACK_API_VERSION}, kind: ${target}, name: <metadata.name> }.`,
    );

type StaticKind<TSpec> = Pick<
  EntityKindDefinition<TSpec>,
  "apiVersion" | "kind" | "label" | "specSchema" | "docs" | "readAccess"
>;

type StaticExtension<TSpec> = Pick<
  EntityKindExtensionDefinition<TSpec>,
  "apiVersion" | "kind" | "namespace" | "specSchema" | "docs"
>;

// ─── System ────────────────────────────────────────────────────────────────

/**
 * Derived from the create contract (the shape the system editor and the AI
 * use): `name` and `description` come from the envelope, the owning team is
 * not managed from Git, and the custom fields (`metadata`) are authored as
 * `fields`.
 */
export const systemSpec = toGitOpsSpec({
  form: CreateSystemInputSchema,
  omit: ["name", "description", "teamId"],
  rename: { metadata: "fields" },
  describe: { fields: FIELDS_DESCRIPTION },
});
const systemSpecSchema = systemSpec.specSchema;

const systemDocs: KindDocs = {
  summary:
    "A system: the thing you monitor, such as a service, an API or a database. Everything else attaches to a system.",
  description: [
    "A **System** is the unit of organization in Checkstack. Health checks, SLOs, incidents, maintenances, dependencies, logs and automations all hang off a system, and the status page and dashboards roll status up per system.",
    "The manifest creates the system and can also attach it to groups and environments. Other plugins add their own sections under `spec` (health checks, dependencies, anomaly overrides); *Extensions* lists every section you can use here.",
    "`metadata.title` is the display name (the name defaults to `metadata.name`); `metadata.description` is the description. A sync is declarative: removing `metadata.description` or `spec.fields` from the manifest clears the stored value.",
  ].join("\n\n"),
  whenToUse: [
    "Declare a System for every service, API, database or site you want monitored and reported on.",
    "Model production, staging and development as **environments of one system** (see *Environment*), not as one system each.",
  ].join("\n\n"),
  examples: [
    {
      title: "System in a group and two environments",
      description:
        "A system with custom fields, a group and two environments. The group and environments are separate documents so the whole example syncs on its own.",
      yaml: `apiVersion: checkstack.dev/v1
kind: Group
metadata:
  name: payments
  title: Payments
spec: {}
---
apiVersion: checkstack.dev/v1
kind: Environment
metadata:
  name: production
  title: Production
spec:
  fields:
    baseUrl: https://payments.example.com
---
apiVersion: checkstack.dev/v1
kind: Environment
metadata:
  name: staging
  title: Staging
spec:
  fields:
    baseUrl: https://payments.staging.example.com
---
apiVersion: checkstack.dev/v1
kind: System
metadata:
  name: payments-api
  title: Payments API
  description: Card and wallet payments for the checkout.
spec:
  fields:
    tier: "1"
    owner: payments-team
  groups:
    - apiVersion: checkstack.dev/v1
      kind: Group
      name: payments
  environments:
    - apiVersion: checkstack.dev/v1
      kind: Environment
      name: production
    - apiVersion: checkstack.dev/v1
      kind: Environment
      name: staging
`,
    },
  ],
  minimalExample: `apiVersion: checkstack.dev/v1
kind: System
metadata:
  name: payments-api
spec: {}
`,
  references: [
    {
      field: "spec.groups[]",
      kind: "Group",
      description:
        "Each entry is a { apiVersion: checkstack.dev/v1, kind: Group, name } reference to a Group manifest.",
    },
    {
      field: "spec.environments[]",
      kind: "Environment",
      description:
        "Each entry is a { apiVersion: checkstack.dev/v1, kind: Environment, name } reference to an Environment manifest.",
    },
  ],
  dependsOn: ["Group", "Environment"],
  onApply: {
    create:
      "Creates the system with its title, description and custom fields, then applies every section in the spec.",
    update:
      "Updates the title, description and custom fields in place (the system keeps its id, so incidents and history stay attached). The manifest is the whole truth: an omitted `metadata.description` clears the description and `spec.fields` replaces the whole field set. A `groups` or `environments` list is the desired set: missing memberships are added and others are removed, so an explicit `[]` detaches all of them. Leave the section out to keep the memberships as they are.",
    delete:
      "Deleting the manifest orphans the system (or deletes it with deletion policy `auto`). Deleting a system is destructive: check what is attached to it (health check assignments, SLOs, dependencies) first.",
  },
  notes: [
    "`metadata.name` is only the GitOps identity. Renaming it creates a second system and orphans the first; change `metadata.title` to rename what people see.",
    "Without a `groups` or `environments` section the memberships stay as they are. Writing it with a list is the desired set, so `groups: []` detaches the system from every group.",
  ],
};

export const systemKindStatic: StaticKind<z.infer<typeof systemSpecSchema>> = {
  apiVersion: CHECKSTACK_API_VERSION,
  kind: "System",
  label: "System",
  specSchema: systemSpecSchema,
  readAccess: catalogAccess.system.read,
  docs: systemDocs,
};

// ─── System.groups / System.environments ───────────────────────────────────

const groupsExtensionDocs: KindExtensionDocs = {
  summary: "Put the system into one or more groups.",
  description:
    "Each entry references a `Group` manifest. On apply the system is added to every listed group and removed from groups that are not listed (the list is the desired set, so `groups: []` removes every membership). Leave the section out to keep the memberships as they are.",
  example: `apiVersion: checkstack.dev/v1
kind: System
metadata:
  name: payments-api
spec:
  groups:
    - apiVersion: checkstack.dev/v1
      kind: Group
      name: payments
`,
  references: [
    {
      field: "spec.groups[]",
      kind: "Group",
      description: "The group to join, by its metadata.name.",
    },
  ],
};

const environmentsExtensionDocs: KindExtensionDocs = {
  summary: "Attach the system to one or more environments.",
  description:
    "Each entry references an `Environment` manifest. On apply the system is attached to every listed environment and detached from the ones not listed (the list is the desired set, so `environments: []` detaches all). Leave the section out to keep the memberships as they are. A health check assigned to the system runs once per environment.",
  example: `apiVersion: checkstack.dev/v1
kind: System
metadata:
  name: payments-api
spec:
  environments:
    - apiVersion: checkstack.dev/v1
      kind: Environment
      name: production
    - apiVersion: checkstack.dev/v1
      kind: Environment
      name: staging
`,
  references: [
    {
      field: "spec.environments[]",
      kind: "Environment",
      description: "The environment to join, by its metadata.name.",
    },
  ],
};

export const systemGroupsExtensionStatic: StaticExtension<
  z.infer<ReturnType<typeof entityRefsSchema>>
> = {
  apiVersion: CHECKSTACK_API_VERSION,
  kind: "System",
  namespace: "groups",
  specSchema: entityRefsSchema("Group"),
  docs: groupsExtensionDocs,
};

export const systemEnvironmentsExtensionStatic: StaticExtension<
  z.infer<ReturnType<typeof entityRefsSchema>>
> = {
  apiVersion: CHECKSTACK_API_VERSION,
  kind: "System",
  namespace: "environments",
  specSchema: entityRefsSchema("Environment"),
  docs: environmentsExtensionDocs,
};

// ─── Group ─────────────────────────────────────────────────────────────────

/** Derived from the create contract: a group has no fields beyond the envelope. */
export const groupSpec = toGitOpsSpec({
  form: CreateGroupInputSchema,
  omit: ["name", "metadata", "teamId"],
});
const groupSpecSchema = groupSpec.specSchema;

export const groupKindStatic: StaticKind<z.infer<typeof groupSpecSchema>> = {
  apiVersion: CHECKSTACK_API_VERSION,
  kind: "Group",
  label: "Group",
  readAccess: catalogAccess.group.read,
  specSchema: groupSpecSchema,
  docs: {
    summary: "A group: a named collection of systems, such as a team or a product area.",
    description: [
      "A **Group** collects systems for navigation and reporting (the catalog, dashboards and status pages can be grouped by it). A group has no fields of its own: its name comes from `metadata.title` (or `metadata.name` when there is no title). Systems join a group with the `groups` section of the `System` kind.",
    ].join("\n\n"),
    whenToUse:
      "Declare a Group for every team, product or area you want to organize systems by. Declare it before (or next to) the systems that join it.",
    examples: [
      {
        title: "Group",
        yaml: `apiVersion: checkstack.dev/v1
kind: Group
metadata:
  name: payments
  title: Payments
spec: {}
`,
      },
    ],
    minimalExample: `apiVersion: checkstack.dev/v1
kind: Group
metadata:
  name: payments
spec: {}
`,
    onApply: {
      create: "Creates the group with `metadata.title` (or `metadata.name`) as its name.",
      update:
        "Renames the group in place when `metadata.title` changes. The group keeps its id and its members.",
      delete:
        "Removing the manifest orphans the group (or deletes it with deletion policy `auto`); its systems stay but leave the group.",
    },
    notes: [
      "`spec` is required but has no fields: write `spec: {}`.",
      "`metadata.description` is not used by groups.",
    ],
  },
};

// ─── Environment ───────────────────────────────────────────────────────────

/** Derived from the create contract, like the System spec. */
export const environmentSpec = toGitOpsSpec({
  form: CreateEnvironmentSchema,
  omit: ["name", "description"],
  rename: { metadata: "fields" },
  describe: { fields: FIELDS_DESCRIPTION },
});
const environmentSpecSchema = environmentSpec.specSchema;

export const environmentKindStatic: StaticKind<
  z.infer<typeof environmentSpecSchema>
> = {
  apiVersion: CHECKSTACK_API_VERSION,
  kind: "Environment",
  label: "Environment",
  readAccess: catalogAccess.environment.read,
  specSchema: environmentSpecSchema,
  docs: {
    summary:
      "An environment such as production or staging. Systems attach to environments; a health check runs once per environment.",
    description: [
      "An **Environment** is an instance-wide deployment stage with free-form custom fields (base URL, region, tier). A system can belong to many environments. A health check assigned to the system runs once per environment, and its configuration can use the environment's fields through templates such as `{{ environment.baseUrl }}`, so one check covers production and staging.",
      "Systems attach to environments with the `environments` section of the `System` kind.",
    ].join("\n\n"),
    whenToUse:
      "Declare an Environment for each stage you monitor (production, staging, a region). Keep values that differ per stage here and values that belong to the system itself in `System.spec.fields`.",
    examples: [
      {
        title: "Production environment",
        yaml: `apiVersion: checkstack.dev/v1
kind: Environment
metadata:
  name: production
  title: Production
  description: Live production traffic
spec:
  fields:
    baseUrl: https://api.example.com
    region: eu-west-1
    tier: "1"
`,
      },
    ],
    minimalExample: `apiVersion: checkstack.dev/v1
kind: Environment
metadata:
  name: production
spec: {}
`,
    onApply: {
      create: "Creates the environment with its title, description and custom fields.",
      update:
        "Updates it in place. The manifest is the whole truth: `spec.fields` replaces the whole field set and an omitted `metadata.description` clears the description.",
      delete:
        "Removing the manifest orphans the environment (or deletes it with deletion policy `auto`, which also removes it from the systems that use it).",
    },
  },
};
