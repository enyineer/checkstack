/**
 * OpenAPI Router - Exposes OpenAPI specification for external applications.
 *
 * This router provides a `/api/openapi.json` endpoint that returns the
 * aggregated OpenAPI specification for all endpoints accessible by
 * external applications (userType: "authenticated" | "public").
 */
import { OpenAPIGenerator } from "@orpc/openapi";
import { ZodToJsonSchemaConverter } from "@orpc/zod/zod4";
import type { AnyContractRouter } from "@orpc/contract";
import type { PluginManager } from "./plugin-manager";
import type { AuthService } from "@checkstack/backend-api";
import { isRuleGranted } from "@checkstack/common";
import type {
  AccessRule,
  InstanceAccess,
  AuthorizationSpec,
  ProcedureDeprecation,
} from "@checkstack/common";
import {
  buildAuthorizationSpec,
  resolveProcedureDocs,
  type DocumentableMeta,
  type ResolvedProcedureDocs,
} from "@checkstack/common";
import { describeDeprecation, formatApiVersionSegment } from "@checkstack/common/host";

/**
 * Check if a user has a specific access rule.
 * Supports wildcard (*) for admin access.
 */
function hasAccess(
  user: { accessRules?: string[] },
  accessRule: string
): boolean {
  if (!user.accessRules) return false;
  return isRuleGranted({ granted: user.accessRules, rule: accessRule });
}

/**
 * Shape of the metadata we surface in the OpenAPI spec as `x-orpc-meta`.
 * `accessRules` are the fully-qualified access rule IDs (e.g.
 * `"catalog.system.read"`), flattened from each procedure's `access`
 * AccessRule[] so doc consumers don't need to know the AccessRule shape.
 */
interface ExposedProcedureMeta {
  userType?: string;
  accessRules?: string[];
  /**
   * The full authorization model, derived from the contract's `access` +
   * `instanceAccess` via the shared mode-descriptor registry. Surfaces the
   * team-grant / per-object dimension the flat `accessRules` list cannot - so an
   * integrator sees the REAL rule, not just the global one.
   */
  authorization?: AuthorizationSpec;
  /** Present when the procedure is marked `meta.deprecated`. */
  deprecated?: ProcedureDeprecation;
  /** The resolved, human-facing documentation (summary, side effects, errors...). */
  docs?: ResolvedProcedureDocs;
}

type RawProcedureMeta = DocumentableMeta & {
  instanceAccess?: InstanceAccess;
  accessNote?: { summary: string };
  access?: AccessRule[];
};

/**
 * Extract procedure metadata from a contract using oRPC internal structure.
 * Returns the raw `meta` block stored on the contract procedure builder.
 */
function extractRawProcedureMeta(contract: unknown): RawProcedureMeta | undefined {
  const orpcData = (contract as Record<string, unknown>)?.["~orpc"] as
    | { meta?: RawProcedureMeta }
    | undefined;
  return orpcData?.meta;
}

/**
 * Build a lookup map of operationId -> exposed metadata from all contracts.
 * operationId format: "pluginId.procedureName".
 *
 * The procedure metadata stores `access` as AccessRule[]; we flatten it to
 * `accessRules: string[]` of qualified IDs (`{pluginId}.{ruleId}`) so the
 * OpenAPI consumer (API docs UI, third-party clients) gets a plain list.
 */
export function buildMetadataLookup(
  contracts: Map<string, AnyContractRouter>
): Map<string, ExposedProcedureMeta> {
  const lookup = new Map<string, ExposedProcedureMeta>();

  for (const [pluginId, contract] of contracts) {
    for (const [procedureName, procedure] of Object.entries(
      contract as Record<string, unknown>
    )) {
      const raw = extractRawProcedureMeta(procedure);
      if (!raw) continue;

      const accessRules = raw.access?.map((rule) => `${pluginId}.${rule.id}`);
      const authorization = buildAuthorizationSpec(raw, pluginId);

      const operationId = `${pluginId}.${procedureName}`;
      lookup.set(operationId, {
        userType: raw.userType,
        ...(accessRules && accessRules.length > 0 ? { accessRules } : {}),
        authorization,
        docs: resolveProcedureDocs({ meta: raw }),
        ...(raw.deprecated ? { deprecated: raw.deprecated } : {}),
      });
    }
  }

  return lookup;
}

type SpecOperation = {
  operationId?: string;
  summary?: string;
  tags?: string[];
  "x-checkstack-docs"?: ResolvedProcedureDocs;
  description?: string;
  deprecated?: boolean;
  "x-orpc-meta"?: unknown;
  "x-checkstack-deprecation"?: ProcedureDeprecation;
  "x-checkstack-api-version"?: number;
};
type SpecPaths = Record<string, Record<string, SpecOperation>>;

/**
 * Generate the OpenAPI specification from registered plugin contracts.
 *
 * ONE document covers every registered contract version of every plugin. Each
 * path carries its version segment (`/rest/<plugin>/v<N>/<procedure>`), so a
 * plugin serving v1 and v2 side by side documents both with no extra wiring:
 * the versions come from the same registry the `/api` and `/rest` routers
 * serve from. The unversioned alias (`/rest/<plugin>/...`, always v1) is
 * deliberately not duplicated here. v1 operationIds are `<plugin>.<procedure>`
 * (unchanged); later versions are `<plugin>.v<N>.<procedure>`.
 */
export async function generateOpenApiSpec({
  pluginManager,
  baseUrl,
}: {
  pluginManager: Pick<PluginManager, "getAllVersionedContracts"> &
    Partial<Pick<PluginManager, "getPluginTitles">>;
  baseUrl: string;
}): Promise<Record<string, unknown>> {
  const versioned = pluginManager.getAllVersionedContracts();

  // Group `version -> { pluginId: contract }`.
  const byVersion = new Map<number, Map<string, AnyContractRouter>>();
  for (const { pluginId, version, contract } of versioned) {
    const bucket = byVersion.get(version) ?? new Map();
    bucket.set(pluginId, contract);
    byVersion.set(version, bucket);
  }

  // Create OpenAPI generator with Zod v4 converter
  const generator = new OpenAPIGenerator({
    schemaConverters: [new ZodToJsonSchemaConverter()],
  });

  const info = {
    title: "Checkstack API",
    version: "1.0.0",
    description: API_OVERVIEW_DESCRIPTION,
  };
  const merged: Record<string, unknown> & { paths: SpecPaths } = {
    paths: {},
  };

  for (const [version, contracts] of [...byVersion].toSorted(
    (a, b) => a[0] - b[0],
  )) {
    const aggregatedContract: Record<string, AnyContractRouter> = {};
    for (const [pluginId, contract] of contracts) {
      aggregatedContract[pluginId] = contract;
    }
    const metadataLookup = buildMetadataLookup(contracts);

    const spec = (await generator.generate(aggregatedContract, {
      info,
      servers: [{ url: baseUrl }],
    })) as { paths?: SpecPaths } & Record<string, unknown>;

    // First version seen supplies the document skeleton (info, servers,
    // components); later versions only contribute paths and extra schemas.
    if (Object.keys(merged).length === 1) {
      Object.assign(merged, { ...spec, paths: merged.paths });
    } else {
      mergeComponentSchemas({ target: merged, source: spec });
    }

    const versionSegment = formatApiVersionSegment({ version });
    for (const [path, methods] of Object.entries(spec.paths ?? {})) {
      const normalized = path.startsWith("/") ? path : `/${path}`;
      // `/<plugin>/<procedure>` -> `/rest/<plugin>/v<N>/<procedure>`.
      const [, pluginSegment = "", ...rest] = normalized.split("/");
      const versionedPath = `/rest/${pluginSegment}/${versionSegment}${
        rest.length > 0 ? `/${rest.join("/")}` : ""
      }`;
      merged.paths[versionedPath] = methods;

      for (const operation of Object.values(methods)) {
        decorateOperation({ operation, metadataLookup, version });
      }
    }
  }

  const titles = pluginManager.getPluginTitles?.() ?? new Map<string, string>();
  const pluginIds = new Set(
    Object.values(merged.paths).flatMap((methods) =>
      Object.values(methods).flatMap((operation) => operation.tags ?? []),
    ),
  );
  merged.tags = [...pluginIds].toSorted().map((pluginId) => ({
    name: pluginId,
    "x-displayName": titles.get(pluginId) ?? pluginId,
  }));
  merged.components = {
    ...(merged.components as Record<string, unknown> | undefined),
    securitySchemes: {
      applicationKey: {
        type: "http",
        scheme: "bearer",
        description:
          "An application key: `Bearer ck_<application-id>_<secret>`. Create one under Settings > Teams and access > Applications.",
      },
    },
  };
  merged.security = [{ applicationKey: [] }];

  return merged as Record<string, unknown>;
}

const API_OVERVIEW_DESCRIPTION = [
  "Checkstack REST API. Every procedure of every plugin is served as `GET` (reads) or `POST` (writes) at `/rest/<plugin>/v<N>/<procedure>`; the unversioned `/rest/<plugin>/<procedure>` is a permanent alias of v1.",
  "Authenticate with an application key in the `Authorization: Bearer ck_<application-id>_<secret>` header. GET inputs are sent as query parameters, POST inputs as a JSON body.",
  "Errors are JSON `{ defined, code, status, message, data? }` with the matching HTTP status.",
].join("\n\n");

function mergeComponentSchemas({
  target,
  source,
}: {
  target: Record<string, unknown>;
  source: Record<string, unknown>;
}): void {
  const sourceSchemas = (
    source.components as { schemas?: Record<string, unknown> } | undefined
  )?.schemas;
  if (!sourceSchemas) return;
  const components = (target.components ??= {}) as {
    schemas?: Record<string, unknown>;
  };
  components.schemas = { ...sourceSchemas, ...components.schemas };
}

/**
 * Add `x-orpc-meta`, fold the authorization summary into the description, and
 * surface deprecation (`deprecated: true` + `x-checkstack-deprecation`) on one
 * operation. Operations of version > 1 get a version-qualified operationId so
 * ids stay unique across versions.
 */
function decorateOperation({
  operation,
  metadataLookup,
  version,
}: {
  operation: SpecOperation;
  metadataLookup: Map<string, ExposedProcedureMeta>;
  version: number;
}): void {
  const originalId = operation.operationId;
  const meta = originalId ? metadataLookup.get(originalId) : undefined;
  operation["x-checkstack-api-version"] = version;
  if (originalId && version !== 1) {
    const dot = originalId.indexOf(".");
    operation.operationId =
      dot === -1
        ? `v${version}.${originalId}`
        : `${originalId.slice(0, dot)}.v${version}.${originalId.slice(dot + 1)}`;
  }
  if (!meta) return;
  const { deprecated, docs, ...exposed } = meta;
  operation["x-orpc-meta"] = exposed;
  if (originalId) operation.tags = [originalId.split(".")[0] ?? originalId];
  const parts: string[] = [];
  if (docs) {
    operation["x-checkstack-docs"] = docs;
    if (docs.summary) operation.summary = docs.summary;
    const body = docs.description || operation.description;
    if (body && body !== docs.summary) parts.push(body);
    if (docs.sideEffects.length > 0 && docs.effect !== "read") {
      parts.push(
        `**Side effects.**\n${docs.sideEffects.map((e) => `- ${e}`).join("\n")}`,
      );
    }
    if (docs.notes.length > 0) {
      parts.push(`**Notes.**\n${docs.notes.map((n) => `- ${n}`).join("\n")}`);
    }
  } else if (operation.description) {
    parts.push(operation.description);
  }
  if (deprecated) {
    operation.deprecated = true;
    operation["x-checkstack-deprecation"] = deprecated;
    parts.push(`**Deprecated.** ${describeDeprecation({ deprecated })}`);
  }
  const summary = exposed.authorization?.summary;
  if (summary) parts.push(`**Authorization.** ${summary}`);
  if (parts.length > 0) operation.description = parts.join("\n\n");
}

/**
 * Create the OpenAPI endpoint handler for Hono.
 * Returns a fetch handler that serves the OpenAPI spec.
 */
export function createOpenApiHandler({
  pluginManager,
  authService,
  baseUrl,
  requiredAccessRule,
}: {
  pluginManager: PluginManager;
  authService: AuthService;
  baseUrl: string;
  requiredAccessRule: string;
}): (req: Request) => Promise<Response> {
  return async (req: Request) => {
    // Authenticate request
    const user = await authService.authenticate(req);

    if (!user) {
      return Response.json({ error: "Unauthorized" }, { status: 401 });
    }

    // Check access rule (applications.manage from auth plugin)
    // Services don't have accesss, so deny them access to docs
    if (user.type === "service" || !hasAccess(user, requiredAccessRule)) {
      return Response.json({ error: "Forbidden" }, { status: 403 });
    }

    try {
      const spec = await generateOpenApiSpec({ pluginManager, baseUrl });

      return Response.json(spec);
    } catch (error) {
      console.error("Failed to generate OpenAPI spec:", error);
      return Response.json(
        { error: "Failed to generate OpenAPI specification" },
        { status: 500 }
      );
    }
  };
}
