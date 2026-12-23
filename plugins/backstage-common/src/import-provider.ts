import { defineForm, field } from "@checkstack/common";
import { CHECKSTACK_API_VERSION, DELETION_POLICIES } from "@checkstack/gitops-common";
import { z } from "zod";

import {
  BACKSTAGE_ANNOTATION_IMPORT,
  isImportAnnotationEnabled,
} from "./annotations";
import {
  backstageEntityRefSchema,
  backstageSourceRef,
  formatBackstageEntityRef,
  parseBackstageEntityRef,
  type BackstageEntityRef,
} from "./entity-ref";
import {
  BACKSTAGE_IMPORT_ALLOWLIST_MAX,
  BACKSTAGE_IMPORT_DEFAULT_SYNC_INTERVAL_SECONDS,
  backstageImportConfigSchema,
} from "./import-config";

/**
 * The `backstage` GitOps import provider (plan v2, decision 3).
 *
 * It reads a Backstage catalog as a read-only service account and creates and
 * owns Checkstack systems for entities annotated `checkstack.dev/import: "true"`,
 * limited by a namespace and kind allow-list. The allow-list and the team
 * defaults persist as the provider's JSON config, and every secret field is
 * listed in `BACKSTAGE_IMPORT_SECRET_FIELDS` so the platform encrypts it.
 *
 * The pure functions here (allow-list selection, the folded entity name, the
 * synthesized System manifest, the dry-run plan) are testable without a network
 * or a database; the backend scraper only fetches the catalog and calls them.
 */

/**
 * The provider form's extra fields: the frozen import config without the
 * fields the platform's shared provider columns already hold (`catalogUrl` is
 * the provider target, `authToken` the encrypted token, `syncIntervalSeconds`
 * the sync interval).
 */
export const backstageImportExtrasSchema = backstageImportConfigSchema.omit({
  catalogUrl: true,
  authToken: true,
  syncIntervalSeconds: true,
});
export type BackstageImportExtras = z.infer<typeof backstageImportExtrasSchema>;

/**
 * The `backstage` provider's config form. The shared provider fields
 * (`target`, `pathPattern`, `syncInterval`, `deletionPolicy`, `authToken`) sit
 * next to the allow-list extras, so the platform's provider storage keeps the
 * allow-list in its JSON config column and encrypts the token.
 */
export const backstageImportProviderForm = defineForm(
  z.object({
    target: field
      .text({
        label: "Backstage URL",
        description: "Base URL of the Backstage catalog API.",
        placeholder: "https://backstage.example.com",
        format: "url",
        section: "connection",
      })
      .trim()
      .min(1)
      .max(2000),
    displayName: field
      .text({
        label: "Provider name",
        description:
          "A name admins read in the provider picker on the Backstage settings page, instead of the raw URL.",
        placeholder: "Backstage (production)",
        section: "connection",
      })
      .max(200)
      .optional(),
    authToken: field
      .secret({
        label: "Catalog service-account token",
        description:
          "A read-only token Checkstack uses to read the catalog. Stored encrypted, never shown again.",
        section: "connection",
      })
      .max(4096)
      .optional(),
    pathPattern: field
      .ui(z.string().trim().min(1).max(1000).default("catalog"), {
        label: "Catalog path",
        description:
          "Kept for the shared provider shape; the Backstage provider reads the catalog API, not a path.",
        section: "connection",
        advanced: true,
      }),
    syncInterval: field
      .duration({
        label: "Sync every",
        description: "How often Checkstack reads the catalog.",
        storedAs: "s",
        presets: ["5m", "15m", "1h"],
        min: "1m",
        max: "24h",
        section: "sync",
      })
      .int()
      .default(BACKSTAGE_IMPORT_DEFAULT_SYNC_INTERVAL_SECONDS),
    deletionPolicy: field
      .enum(DELETION_POLICIES, {
        label: "When an entity disappears",
        labels: {
          orphan: "Keep the system for review",
          auto: "Delete the system",
        },
        section: "sync",
      })
      .default("orphan"),
    namespaces: field
      .ui(
        z
          .array(z.string().min(1).max(128))
          .min(1)
          .max(BACKSTAGE_IMPORT_ALLOWLIST_MAX),
        {
          label: "Namespaces",
          description: "Only entities in these namespaces may create systems.",
          placeholder: "default",
          section: "allowlist",
        },
      ),
    kinds: field
      .ui(
        z
          .array(z.string().min(1).max(64))
          .min(1)
          .max(BACKSTAGE_IMPORT_ALLOWLIST_MAX),
        {
          label: "Kinds",
          description:
            "Only entities of these kinds may create systems (for example component, system).",
          placeholder: "component",
          section: "allowlist",
        },
      ),
    defaultOwnerGroup: field
      .text({
        label: "Fallback owner group",
        description: "Owner group used when an entity has no owner.",
        section: "teams",
      })
      .max(256)
      .optional(),
    createTeamPerOwnerGroup: field
      .boolean({
        label: "Create a team per owner group",
        description:
          "Create one Checkstack team per Backstage owner group, with membership synced from the group.",
        section: "teams",
      })
      .default(true),
    fallbackTeamId: field
      .text({
        label: "Fallback team",
        description:
          "Team imported systems go to when per-group teams are off or the owner group is unknown.",
        section: "teams",
      })
      .max(128)
      .optional(),
    groupTeamMap: field
      .keyValue({
        label: "Group to team map",
        description:
          "Map a Backstage owner group to an existing Checkstack team id. Takes precedence over the per-group team and the fallback.",
        keyLabel: "Backstage group ref (group:default/payments)",
        valueLabel: "Checkstack team id",
        section: "teams",
      })
      .optional(),
  }),
  {
    sections: [
      { id: "connection", title: "Connection" },
      { id: "allowlist", title: "Allow-list" },
      { id: "teams", title: "Teams" },
      { id: "sync", title: "Sync" },
    ],
    summary: (value) => `Imports systems from ${value.target}`,
  },
);

/** The subset of a Backstage catalog entity the import reads. */
export const backstageCatalogEntitySchema = z.object({
  apiVersion: z.string(),
  kind: z.string().min(1).max(64),
  metadata: z.object({
    name: z.string().min(1).max(256),
    namespace: z.string().min(1).max(128).default("default"),
    title: z.string().max(500).optional(),
    description: z.string().max(2000).optional(),
    annotations: z.record(z.string(), z.string()).optional(),
  }),
});
export type BackstageCatalogEntity = z.infer<typeof backstageCatalogEntitySchema>;

/** Whether an entity opts into import AND is inside the allow-list. */
export function isEntityImported({
  entity,
  namespaces,
  kinds,
}: {
  entity: BackstageCatalogEntity;
  namespaces: readonly string[];
  kinds: readonly string[];
}): boolean {
  const wantsImport = isImportAnnotationEnabled({
    value: entity.metadata.annotations?.[BACKSTAGE_ANNOTATION_IMPORT],
  });
  if (!wantsImport) return false;
  const allowedNamespaces = new Set(namespaces.map((value) => value.toLowerCase()));
  const allowedKinds = new Set(kinds.map((value) => value.toLowerCase()));
  return (
    allowedNamespaces.has(entity.metadata.namespace.toLowerCase()) &&
    allowedKinds.has(entity.kind.toLowerCase())
  );
}

/** The entity ref of a parsed catalog entity (kind normalized to lowercase). */
export function catalogEntityRef({
  entity,
}: {
  entity: BackstageCatalogEntity;
}): string {
  return formatBackstageEntityRef({
    ref: {
      kind: entity.kind.toLowerCase(),
      namespace: entity.metadata.namespace,
      name: entity.metadata.name,
    },
  });
}

/**
 * A short, stable hash of a source ref, used to keep a folded entity name
 * unique when two refs share a slug. Not security: readability plus uniqueness.
 */
function shortHash({ value }: { value: string }): string {
  let hash = 2_166_136_261;
  for (let index = 0; index < value.length; index += 1) {
    hash ^= value.codePointAt(index) ?? 0;
    hash = Math.imul(hash, 16_777_619);
  }
  return (hash >>> 0).toString(16).padStart(8, "0").slice(0, 6);
}

/** Trim a run of a character from both ends, without a backtracking regex. */
function trimRuns({ value, char }: { value: string; char: string }): string {
  let start = 0;
  let end = value.length;
  while (start < end && value[start] === char) start += 1;
  while (end > start && value[end - 1] === char) end -= 1;
  return value.slice(start, end);
}

/** The maximum length of a Checkstack entity name (the envelope's bound). */
const ENTITY_NAME_MAX = 63;

/**
 * Fold a Backstage source ref into a unique, regex-valid Checkstack entity name
 * (`^[a-z0-9][a-z0-9-]*$`, max 63). The `backstage-` prefix keeps it from
 * colliding with a Git provider's `(kind, entityName)` provenance.
 */
export function foldBackstageEntityName({ sourceRef }: { sourceRef: string }): string {
  const slug = trimRuns({
    value: sourceRef.toLowerCase().replaceAll(/[^a-z0-9]+/g, "-"),
    char: "-",
  });
  const suffix = `-${shortHash({ value: sourceRef })}`;
  const base = `backstage-${slug}`;
  return base.length + suffix.length <= ENTITY_NAME_MAX
    ? `${base}${suffix}`
    : `${base.slice(0, ENTITY_NAME_MAX - suffix.length)}${suffix}`;
}

/** The provenance source ref of a catalog entity (kind normalized to lowercase). */
export function catalogEntitySourceRef({
  entity,
}: {
  entity: BackstageCatalogEntity;
}): string {
  const ref: BackstageEntityRef = {
    kind: entity.kind.toLowerCase(),
    namespace: entity.metadata.namespace,
    name: entity.metadata.name,
  };
  return backstageSourceRef({ ref });
}

/**
 * The DISPLAY name an imported system gets: the entity's `metadata.title`,
 * else its `metadata.name` (for example "payments-api"). The stable provenance
 * identity stays separate (the folded entity name, see
 * {@link foldBackstageEntityName}), so renaming an entity's title renames the
 * system in place while the import still recognizes the entity.
 */
export function backstageSystemDisplayName({
  entity,
}: {
  entity: BackstageCatalogEntity;
}): string {
  return entity.metadata.title ?? entity.metadata.name;
}

/**
 * The System manifest the import synthesizes for one entity, as JSON (a subset
 * of YAML, so the GitOps document parser reads it unchanged). `metadata.name`
 * is the STABLE provenance identity (the folded entity name); `metadata.title`
 * is the display name people see ({@link backstageSystemDisplayName}).
 */
export function buildBackstageSystemManifest({
  entity,
}: {
  entity: BackstageCatalogEntity;
}): string {
  const sourceRef = catalogEntitySourceRef({ entity });
  const manifest = {
    apiVersion: CHECKSTACK_API_VERSION,
    kind: "System",
    metadata: {
      name: foldBackstageEntityName({ sourceRef }),
      title: backstageSystemDisplayName({ entity }),
      ...(entity.metadata.description === undefined
        ? {}
        : { description: entity.metadata.description }),
    },
    spec: {},
  };
  return JSON.stringify(manifest, null, 2);
}

/** The catalog UI URL of an entity, for the "open in Backstage" deep link. */
export function backstageEntityCatalogUrl({
  target,
  entity,
}: {
  target: string;
  entity: BackstageCatalogEntity;
}): string {
  const base = trimRuns({ value: target, char: "/" });
  const { namespace, kind, name } = {
    namespace: entity.metadata.namespace,
    kind: entity.kind.toLowerCase(),
    name: entity.metadata.name,
  };
  return `${base}/catalog/${namespace}/${kind}/${name}`;
}

/**
 * The catalog UI URL of an entity REF (`component:default/payments-api`), the
 * shape a stored provenance `filePath` has. Used to build the "open in
 * Backstage" deep link from the provider's configured base URL, so a synced
 * system links back to the catalog entity it was imported from.
 */
export function backstageCatalogUrlFromRef({
  base,
  entityRef,
}: {
  base: string;
  entityRef: string;
}): string | undefined {
  const parsed = parseBackstageEntityRef({ ref: entityRef });
  if (!parsed) return undefined;
  const trimmed = trimRuns({ value: base, char: "/" });
  return `${trimmed}/catalog/${parsed.namespace}/${parsed.kind}/${parsed.name}`;
}

/** One planned change in the import's dry run. */
export const backstageImportPlanEntrySchema = z.object({
  entityRef: backstageEntityRefSchema,
  /** The DISPLAY name the system gets (the entity's title, else its name). */
  systemName: z.string().min(1).max(256),
  /**
   * The STABLE provenance identity (the folded entity name). Shown as secondary
   * text; it is what a re-sync recognizes the entity by, never the display name.
   */
  systemKey: z.string().min(1).max(256),
  action: z.enum(["create", "update"]),
  /** A line people read, e.g. "Create system payments-api from component:default/payments-api". */
  summary: z.string().min(1).max(500),
  /** Deep link to the catalog entity, when the provider's base URL is known. */
  sourceUrl: z.url().max(2000).optional(),
});
export type BackstageImportPlanEntry = z.infer<typeof backstageImportPlanEntrySchema>;

/** The import's dry run: what a sync would create, update and orphan. */
export const backstageImportPlanSchema = z.object({
  create: z.array(backstageImportPlanEntrySchema),
  update: z.array(backstageImportPlanEntrySchema),
  /** Entity names Checkstack manages that the catalog no longer provides. */
  orphan: z.array(z.string().min(1).max(256)),
  /** The line people read above the diff, e.g. "12 to create, 3 to update, 1 orphan". */
  summary: z.string().min(1).max(500),
});
export type BackstageImportPlan = z.infer<typeof backstageImportPlanSchema>;

/**
 * Plan an import run without writing anything: for every allow-listed entity,
 * create a new system or update the one Checkstack already owns, and list the
 * managed systems the catalog no longer provides as orphans. When the
 * provider's catalog base URL is known, every entry carries a deep link to the
 * entity it comes from.
 */
export function planBackstageImport({
  entities,
  namespaces,
  kinds,
  managedEntityNames,
  baseUrl,
}: {
  entities: readonly BackstageCatalogEntity[];
  namespaces: readonly string[];
  kinds: readonly string[];
  /** Entity names (folded) Checkstack already manages for this provider. */
  managedEntityNames: readonly string[];
  /** The provider's Backstage base URL, for the per-entry deep link. */
  baseUrl?: string;
}): BackstageImportPlan {
  const managed = new Set(managedEntityNames);
  const create: BackstageImportPlanEntry[] = [];
  const update: BackstageImportPlanEntry[] = [];
  const seen = new Set<string>();

  for (const entity of entities) {
    if (!isEntityImported({ entity, namespaces, kinds })) continue;
    const sourceRef = catalogEntitySourceRef({ entity });
    const systemKey = foldBackstageEntityName({ sourceRef });
    if (seen.has(systemKey)) continue;
    seen.add(systemKey);
    const systemName = backstageSystemDisplayName({ entity });
    const entityRef = catalogEntityRef({ entity });
    const action = managed.has(systemKey) ? "update" : "create";
    const sourceUrl =
      baseUrl === undefined ? undefined : backstageEntityCatalogUrl({ target: baseUrl, entity });
    const entry: BackstageImportPlanEntry = {
      entityRef,
      systemName,
      systemKey,
      action,
      summary: `${action === "create" ? "Create" : "Update"} system ${systemName} from ${entityRef}`,
      ...(sourceUrl === undefined ? {} : { sourceUrl }),
    };
    if (action === "create") create.push(entry);
    else update.push(entry);
  }

  const orphan = [...managed].filter((name) => !seen.has(name)).toSorted();
  return {
    create,
    update,
    orphan,
    summary: `${create.length} to create, ${update.length} to update, ${orphan.length} orphan${orphan.length === 1 ? "" : "s"}`,
  };
}
