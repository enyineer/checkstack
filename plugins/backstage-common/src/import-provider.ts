import { defineForm, field, qualifyId } from "@checkstack/common";
import { CHECKSTACK_API_VERSION, DELETION_POLICIES } from "@checkstack/gitops-common";
import { z } from "zod";

import {
  BACKSTAGE_ANNOTATION_IMPORT,
  isImportAnnotationEnabled,
} from "./annotations";
import { pluginMetadata } from "./plugin-metadata";
import { backstageGroupTeamsKind, backstageTeamKind } from "./team-fields";
import {
  backstageEntityRefSchema,
  backstageSourceRef,
  clippedText,
  optionalPart,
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
 * defaults persist as the provider's JSON config; the token is stored encrypted,
 * apart from it (see {@link backstageImportExtrasSchema}).
 *
 * The pure functions here (allow-list selection, the folded entity name, the
 * synthesized System manifest, the dry-run plan) are testable without a network
 * or a database; the backend scraper only fetches the catalog and calls them.
 */

/** The local id of the import provider type (stored qualified, see below). */
export const BACKSTAGE_IMPORT_PROVIDER_LOCAL_ID = "import";

/**
 * The id provider rows store for the import: the GitOps registry qualifies the
 * local id with this plugin's id, so it is `backstage.import`.
 */
export const BACKSTAGE_IMPORT_PROVIDER_TYPE_ID = qualifyId({
  pluginId: pluginMetadata.pluginId,
  localId: BACKSTAGE_IMPORT_PROVIDER_LOCAL_ID,
});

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
        description: "The address you open Backstage with.",
        placeholder: "https://backstage.example.com",
        format: "url",
        destination: true,
        section: "connection",
      })
      .trim()
      .min(1)
      .max(2000),
    displayName: field
      .text({
        label: "Provider name",
        description:
          "How this Backstage is called in Checkstack. Without a name, its address is shown.",
        placeholder: "Backstage (production)",
        section: "connection",
      })
      .max(200)
      .optional(),
    authToken: field
      .secret({
        label: "Access token",
        description:
          "A token that can read the Backstage catalog. It is stored encrypted and never shown again.",
        section: "connection",
      })
      .max(4096)
      .optional(),
    pathPattern: field
      .ui(z.string().trim().min(1).max(1000).default("catalog"), {
        label: "Catalog path",
        description:
          "Not used for Backstage: Checkstack always reads the whole catalog.",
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
        label: "When a component is removed from Backstage",
        labels: {
          orphan: "Keep the system and ask what to do",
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
          description: "Only components in these Backstage namespaces become systems.",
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
            "Only these Backstage kinds become systems, for example component or api.",
          placeholder: "component",
          section: "allowlist",
        },
      ),
    defaultOwnerGroup: field
      .text({
        label: "Group for components without an owner",
        description:
          "The Backstage group that counts as the owner when a component names none. Its team gets the system.",
        placeholder: "group:default/platform",
        section: "teams",
      })
      .max(256)
      .optional(),
    createTeamPerOwnerGroup: field
      .boolean({
        label: "Create a team for every Backstage group",
        description:
          "Each Backstage group becomes a Checkstack team with the same people.",
        section: "teams",
      })
      .default(true),
    fallbackTeamId: field
      .custom(backstageTeamKind, {
        label: "Team for everything else",
        description:
          "Gets the systems of owners that have no team of their own, and the people of every Backstage group when no team is made per group.",
        section: "teams",
      })
      .optional(),
    groupTeamMap: field
      .custom(backstageGroupTeamsKind, {
        label: "Teams of Backstage groups",
        description:
          "Choose which Checkstack team gets the people and the systems of a Backstage group. This wins over the settings above.",
        section: "teams",
      })
      .optional(),
  }),
  {
    sections: [
      { id: "connection", title: "Connection" },
      { id: "allowlist", title: "What to import" },
      { id: "teams", title: "Teams" },
      { id: "sync", title: "Sync" },
    ],
    summary: (value) => `Imports systems from ${value.target}`,
  },
);

/**
 * The subset of a Backstage catalog entity the import reads. Only what names an
 * entity is required: an entity that is left out looks removed, and its system
 * goes with it.
 */
export const backstageCatalogEntitySchema = z.object({
  apiVersion: clippedText({ max: 512 }),
  kind: z.string().min(1).max(64),
  metadata: z.object({
    name: z.string().min(1).max(256),
    namespace: z.string().min(1).max(128).default("default"),
    // The longest name a system can have.
    title: clippedText({ max: 200 }),
    description: clippedText({ max: 2000 }),
    annotations: optionalPart(
      z.record(z.string(), z.unknown()).transform((all) =>
        Object.fromEntries(
          Object.entries(all).flatMap(([key, value]) =>
            typeof value === "string" || typeof value === "boolean"
              ? [[key, String(value)] as const]
              : [],
          ),
        ),
      ),
    ),
  }),
  spec: optionalPart(z.object({ owner: clippedText({ max: 512 }) })),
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

/**
 * The entity ref of a parsed catalog entity, in the catalog's own case (only the
 * kind is lower case): what GitOps knows the entity by. Links and people are
 * stored under the canonical ref, see `canonicalBackstageRef`.
 */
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

/** A system the import created whose entity the catalog no longer provides. */
export const backstageImportOrphanSchema = z.object({
  /** The name people know the system by. */
  systemName: z.string().min(1).max(500),
  /** The stable provenance identity (see {@link foldBackstageEntityName}). */
  systemKey: z.string().min(1).max(256),
});
export type BackstageImportOrphan = z.infer<typeof backstageImportOrphanSchema>;

/** What an import would do: create, update, leave alone and orphan. */
export const backstageImportPlanSchema = z.object({
  create: z.array(backstageImportPlanEntrySchema),
  /** Systems whose entity changed since the last sync. */
  update: z.array(backstageImportPlanEntrySchema),
  /** How many systems are already as the catalog has them. */
  unchangedCount: z.number().int().nonnegative(),
  /** Systems Checkstack manages that the catalog no longer provides. */
  orphan: z.array(backstageImportOrphanSchema),
  /** The line people read above the list, e.g. "12 new, 3 changed, 1 no longer in Backstage". */
  summary: z.string().min(1).max(500),
});
export type BackstageImportPlan = z.infer<typeof backstageImportPlanSchema>;

/** A system the import already manages, as the plan compares it. */
export interface ManagedBackstageSystem {
  /** The folded entity name. */
  name: string;
  /** The display name of the last sync. */
  title?: string;
  /** Whether the last sync applied exactly this manifest. */
  isUnchanged: (args: { content: string }) => boolean;
}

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
  managed: managedSystems,
  baseUrl,
  complete = true,
}: {
  entities: readonly BackstageCatalogEntity[];
  namespaces: readonly string[];
  kinds: readonly string[];
  /** The systems Checkstack already manages for this provider. */
  managed: readonly ManagedBackstageSystem[];
  /** The provider's Backstage base URL, for the per-entry deep link. */
  baseUrl?: string;
  /**
   * False when an entity marked for import could not be read. A sync then
   * removes nothing, so the plan lists no orphans.
   */
  complete?: boolean;
}): BackstageImportPlan {
  const managed = new Map(managedSystems.map((system) => [system.name, system]));
  const create: BackstageImportPlanEntry[] = [];
  const update: BackstageImportPlanEntry[] = [];
  let unchangedCount = 0;
  const seen = new Set<string>();

  for (const entity of entities) {
    if (!isEntityImported({ entity, namespaces, kinds })) continue;
    const sourceRef = catalogEntitySourceRef({ entity });
    const systemKey = foldBackstageEntityName({ sourceRef });
    if (seen.has(systemKey)) continue;
    seen.add(systemKey);
    const systemName = backstageSystemDisplayName({ entity });
    const entityRef = catalogEntityRef({ entity });
    const known = managed.get(systemKey);
    if (known?.isUnchanged({ content: buildBackstageSystemManifest({ entity }) })) {
      unchangedCount += 1;
      continue;
    }
    const action = known ? "update" : "create";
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

  const orphan = (complete ? [...managed.values()] : [])
    .filter((system) => !seen.has(system.name))
    .map((system) => ({ systemName: system.title ?? system.name, systemKey: system.name }))
    .toSorted((a, b) => a.systemName.localeCompare(b.systemName));
  return {
    create,
    update,
    unchangedCount,
    orphan,
    summary: `${create.length} new, ${update.length} changed, ${
      complete
        ? `${orphan.length} no longer in Backstage`
        : "nothing removed because a component could not be read"
    }`,
  };
}
