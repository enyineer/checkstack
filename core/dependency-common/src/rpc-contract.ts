import { z } from "zod";
import { createClientDefinition, proc, ResourceIdSchema } from "@checkstack/common";
import { dependencyAccess } from "./access";
import { pluginMetadata } from "./plugin-metadata";
import {
  DependencySchema,
  DependencyWarningSchema,
  CreateDependencyInputSchema,
  UpdateDependencyInputSchema,
  NodePositionSchema,
} from "./schemas";


export const dependencyContract = {
  // ==========================================================================
  // READ ENDPOINTS (public - accessible by anyone with read access)
  // ==========================================================================

  /** Get all dependencies for a system (both directions) */
  listSystemDependencies: proc({
    ai: {
      effect: "read",
      description:
        "List the dependencies of one system, upstream (what it depends on), downstream (what depends on it) or both. Find the system id with {{tool:catalog.listSystems}}.",
    },
    operationType: "query",
    userType: "public",
    access: [dependencyAccess.dependency.read],
    instanceAccess: { idParam: "systemId" },
    accessNote: {
      summary:
        "edges whose other endpoint is a catalog system the caller cannot read are omitted.",
    },
  })
    .input(
      z.object({
        systemId: ResourceIdSchema.describe("Id of the system."),
        direction: z
          .enum(["upstream", "downstream", "both"])
          .optional()
          .default("both")
          .describe(
            "upstream lists what the system depends on, downstream lists what depends on it.",
          ),
      }),
    )
    .output(z.object({ dependencies: z.array(DependencySchema) })),

  /**
   * Get the full dependency graph (all dependencies, for the canvas).
   * Same data as the per-system lists, so it needs the same `dependency.read`
   * rule ("View dependencies") and is `public`: a guest holding that rule
   * (Anonymous role) sees the map, narrowed to edges whose BOTH systems are
   * readable for the caller (team-private systems never show to a guest).
   */
  listDependencies: proc({
    ai: {
      effect: "read",
      name: "dependency.list",
      description:
        "List all cross-system dependencies (the dependency graph) between catalog systems.",
    },
    operationType: "query",
    userType: "public",
    access: [dependencyAccess.dependency.read],
    // Deliberately not scoped on the dependency type: the handler narrows every
    // edge to systems the caller can read (see `accessNote`).
    instanceAccess: { global: true },
    accessNote: {
      summary:
        "only edges whose source AND target catalog systems the caller can read are returned; anonymous callers see only edges between systems that are not team-private.",
    },
  }).output(z.object({ dependencies: z.array(DependencySchema) })),

  /** Bulk-fetch derived warnings for multiple systems (for dashboard badges) */
  getBulkWarnings: proc({
    ai: {
      effect: "read",
      description:
        "Get derived dependency warnings (for example an upstream system that is down) for several systems at once. System ids come from {{tool:catalog.listSystems}}.",
    },
    operationType: "query",
    userType: "public",
    access: [dependencyAccess.dependency.read],
    instanceAccess: { recordKey: "warnings" },
  })
    .route({ method: "POST" })
    .input(
      z.object({
        systemIds: z
          .array(ResourceIdSchema)
          .max(500)
          .describe("Ids of the systems to evaluate."),
      }),
    )
    .output(
      z.object({
        warnings: z.record(z.string(), DependencyWarningSchema),
      }),
    ),

  /** Get dependency warnings for a single system */
  getWarningsForSystem: proc({
    ai: {
      effect: "read",
      description:
        "Get the derived dependency warning for one system, or null when none applies. Find the system id with {{tool:catalog.listSystems}}.",
    },
    operationType: "query",
    userType: "public",
    access: [dependencyAccess.dependency.read],
    instanceAccess: { idParam: "systemId" },
  })
    .input(z.object({ systemId: ResourceIdSchema.describe("Id of the system.") }))
    .output(DependencyWarningSchema.nullable()),

  // ==========================================================================
  // MANAGEMENT ENDPOINTS (authenticated with manage access)
  // ==========================================================================

  /** Create a new dependency with cycle detection */
  createDependency: proc({
    ai: {
      effect: "mutate",
      description:
        "Declare that a source system depends on a target system. Rejects edges that would create a cycle. System ids come from {{tool:catalog.listSystems}}.",
    },
    operationType: "mutation",
    userType: "authenticated",
    access: [dependencyAccess.dependency.manage],
    // A dependency edge is authorized by MANAGE on its SOURCE system (the target
    // is not access-checked). Scope on the `catalog.system` parent so a team
    // that manages the source system may edit its dependencies without the
    // global `dependency.manage` rule. (An `idParam` here would wrongly look for
    // a `dependency` grant keyed by the system id, which never exists.)
    instanceAccess: {
      parentScope: {
        resourceType: "catalog.system",
        action: "manage",
        idParam: "sourceSystemId",
      },
    },
    accessNote: {
      summary:
        "the caller must also be able to READ the target catalog system (NOT_FOUND otherwise).",
    },
  })
    .input(CreateDependencyInputSchema)
    .output(DependencySchema),

  /** Update an existing dependency */
  updateDependency: proc({
    ai: {
      effect: "mutate",
      description:
        "Change an existing dependency edge. Get the dependency id and its source system id from {{tool:dependency.listSystemDependencies}}.",
    },
    operationType: "mutation",
    userType: "authenticated",
    access: [dependencyAccess.dependency.manage],
    // Authorized by MANAGE on the source system (`systemId`).
    instanceAccess: {
      parentScope: {
        resourceType: "catalog.system",
        action: "manage",
        idParam: "systemId",
      },
    },
    accessNote: {
      summary:
        "the dependency must have `systemId` as its SOURCE system (NOT_FOUND otherwise), so a manager of one system cannot act on another system's edges.",
    },
  })
    .route({ method: "PATCH" })
    .input(UpdateDependencyInputSchema)
    .output(DependencySchema),

  /** Delete a dependency */
  deleteDependency: proc({
    ai: {
      effect: "destructive",
      description:
        "Delete a dependency edge. Get the dependency id and its source system id from {{tool:dependency.listSystemDependencies}}.",
    },
    operationType: "mutation",
    userType: "authenticated",
    access: [dependencyAccess.dependency.manage],
    // Authorized by MANAGE on the source system (`systemId`).
    instanceAccess: {
      parentScope: {
        resourceType: "catalog.system",
        action: "manage",
        idParam: "systemId",
      },
    },
    accessNote: {
      summary:
        "the dependency must have `systemId` as its SOURCE system (NOT_FOUND otherwise), so a manager of one system cannot act on another system's edges.",
    },
  })
    .route({ method: "DELETE" })
    .input(
      z.object({
        id: ResourceIdSchema.describe("Id of the dependency to delete."),
        systemId: ResourceIdSchema.describe(
          "Id of the dependency's source system (the one that depends on the target).",
        ),
      }),
    )
    .output(z.object({ success: z.boolean() })),

  // ==========================================================================
  // NODE POSITIONS (signed-in users only - per-user canvas layout persistence)
  // Gated by dependency.read - canvas layout only matters to map viewers.
  // Guests see the default layout (nothing is saved for them).
  // ==========================================================================

  /** Get saved node positions for the dependency map canvas */
  getNodePositions: proc({
    ai: {
      exclude:
        "Per-user canvas layout coordinates for the dependency map; UI plumbing with no meaning outside the map view.",
    },
    operationType: "query",
    userType: "user",
    access: [dependencyAccess.dependency.read],
    // Per-user layout, not a dependency record: nothing to team-scope.
    instanceAccess: { global: true },
  }).output(z.object({ positions: z.array(NodePositionSchema) })),

  /** Save node positions for the dependency map canvas */
  saveNodePositions: proc({
    ai: {
      exclude:
        "Per-user canvas layout coordinates for the dependency map; UI plumbing with no meaning outside the map view.",
    },
    operationType: "mutation",
    userType: "user",
    access: [dependencyAccess.dependency.read],
    // Per-user layout, not a dependency record: nothing to team-scope.
    instanceAccess: { global: true },
  })
    .input(z.object({ positions: z.array(NodePositionSchema).max(5000) }))
    .output(z.object({ success: z.boolean() })),
};

// Export contract type
export type DependencyContract = typeof dependencyContract;

// Export client definition for type-safe forPlugin usage
// Use: const client = rpcApi.forPlugin(DependencyApi);
export const DependencyApi = createClientDefinition(
  dependencyContract,
  pluginMetadata,
);
