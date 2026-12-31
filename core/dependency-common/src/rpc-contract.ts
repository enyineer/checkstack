import { catalogResourceTypes } from "@checkstack/catalog-common";
import { z } from "zod";
import { createClientDefinition, proc, ResourceIdSchema } from "@checkstack/common";
import { dependencyAccess, dependencyResourceTypes } from "./access";
import { pluginMetadata } from "./plugin-metadata";
import {
  DependencySchema,
  DependencyWarningSchema,
  CreateDependencyInputSchema,
  UpdateDependencyInputSchema,
  NodePositionSchema,
} from "./schemas";
import { emitsSignal } from "@checkstack/signal-common";
import { DEPENDENCY_CHANGED, DEPENDENCY_WARNINGS_CHANGED } from "./realtime-signals";


export const dependencyContract = {
  // ==========================================================================
  // READ ENDPOINTS (public - accessible by anyone with read access)
  // ==========================================================================

  /** Get all dependencies for a system (both directions) */
  listSystemDependencies: proc({
    ai: {
      label: "List system dependencies",
      effect: "read",
      callAssistant: true,
      description:
        "List the dependencies of one system, upstream (what it depends on), downstream (what depends on it) or both. Find the system id with {{tool:catalog.listSystems}}.",
    },
    userType: "public",
    access: [dependencyAccess.dependency.read],
    // Keyed by a SYSTEM id, so it is authorized on `catalog.system` (read),
    // never on the dependency type: no grant is ever keyed by a system id on
    // `dependency.dependency`, so `{ by: "id" }` here 403'd a team member of
    // the system and let a global reader see a team-private system's edges.
    instanceAccess: { by: "parent", type: catalogResourceTypes.system, action: "read", idParam: "systemId" },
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
      label: "List dependencies",
      effect: "read",
      callAssistant: true,
      id: "dependency.list",
      description:
        "List all cross-system dependencies (the dependency graph) between catalog systems.",
    },
    userType: "public",
    access: [dependencyAccess.dependency.read],
    // Deliberately not scoped on the dependency type: the handler narrows every
    // edge to systems the caller can read (see `accessNote`).
    instanceAccess: { by: "global" },
    accessNote: {
      summary:
        "only edges whose source AND target catalog systems the caller can read are returned; anonymous callers see only edges between systems that are not team-private.",
    },
  }).output(z.object({ dependencies: z.array(DependencySchema) })),

  /** Bulk-fetch derived warnings for multiple systems (for dashboard badges) */
  getBulkWarnings: proc({
    ai: {
      label: "Get bulk warnings",
      effect: "read",
      callAssistant: true,
      description:
        "Get derived dependency warnings (for example an upstream system that is down) for several systems at once. System ids come from {{tool:catalog.listSystems}}.",
    },
    userType: "public",
    access: [dependencyAccess.dependency.read],
    instanceAccess: { by: "parentRecord", type: catalogResourceTypes.system, action: "read", key: "warnings" },
    accessNote: {
      summary:
        "each warning is derived only from dependency edges whose systems the caller can read, so an upstream system the caller cannot read never appears in `affectedUpstreams` (nor drives the derived state).",
    },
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
      label: "Get warnings for system",
      effect: "read",
      callAssistant: true,
      description:
        "Get the derived dependency warning for one system, or null when none applies. Find the system id with {{tool:catalog.listSystems}}.",
    },
    userType: "public",
    access: [dependencyAccess.dependency.read],
    // Keyed by a SYSTEM id: authorized on `catalog.system` (see above).
    instanceAccess: { by: "parent", type: catalogResourceTypes.system, action: "read", idParam: "systemId" },
    accessNote: {
      summary:
        "the warning is derived only from dependency edges whose systems the caller can read, so an upstream system the caller cannot read never appears in `affectedUpstreams` (nor drives the derived state).",
    },
  })
    .input(z.object({ systemId: ResourceIdSchema.describe("Id of the system.") }))
    .output(DependencyWarningSchema.nullable()),

  // ==========================================================================
  // MANAGEMENT ENDPOINTS (authenticated with manage access)
  // ==========================================================================

  /** Create a new dependency with cycle detection */
  createDependency: proc({
    docs: {
      summary: "Create a dependency from one system to another",
      sideEffects: [
        "Stores the edge and fires the dependency created trigger for automations.",
        "Broadcasts realtime dependency and warning signals so the map and warnings refresh.",
      ],
      notes: [
        "You need manage on both systems, because the edge inherits access through both.",
        "Cycles and duplicate edges are rejected with BAD_REQUEST.",
      ],
      errors: [
        { code: "NOT_FOUND", when: "The target system does not exist." },
      ],
      idempotent: false,
    },
    ai: {
      label: "Create dependency",
      effect: "mutate",
      names: {
        "healthCheckRules.healthCheckId": { resource: "healthcheck.healthcheck", noun: "health check" },
      },
      description:
        "Declare that a source system depends on a target system. Rejects edges that would create a cycle. System ids come from {{tool:catalog.listSystems}}.",
    },
    emits: [
      emitsSignal({
        signal: DEPENDENCY_CHANGED,
        payload: ({
          output,
        }: {
          input: unknown;
          output: {
            id: string;
            sourceSystemId: string;
            targetSystemId: string;
          };
        }) => ({
          dependencyId: output.id,
          sourceSystemId: output.sourceSystemId,
          targetSystemId: output.targetSystemId,
          action: "created",
        }),
      }),
      emitsSignal({
        signal: DEPENDENCY_WARNINGS_CHANGED,
        payload: ({
          output,
        }: {
          input: unknown;
          output: { sourceSystemId: string };
        }) => ({ affectedSystemIds: [output.sourceSystemId] }),
      }),
    ],
    userType: "authenticated",
    access: [dependencyAccess.dependency.manage],
    // Creating an edge needs MANAGE on its SOURCE system here (the edge has no
    // id yet) and on its TARGET system in the handler: an edge inherits through
    // BOTH systems (configuration), so the creator must be able to change it
    // afterwards. (An `idParam` would wrongly look for a `dependency` grant
    // keyed by the system id, which never exists.)
    instanceAccess: { by: "parent", type: catalogResourceTypes.system, action: "manage", idParam: "sourceSystemId" },
    gitops: { kind: "System", idParam: "sourceSystemId" },
    accessNote: {
      summary:
        "the caller must also be able to MANAGE the target catalog system (NOT_FOUND when it cannot be read, FORBIDDEN when it is readable but not manageable), because the edge inherits access through both of its systems.",
    },
  })
    .input(CreateDependencyInputSchema)
    .output(DependencySchema),

  /** Update an existing dependency */
  updateDependency: proc({
    docs: {
      summary: "Change a dependency's description or settings",
      sideEffects: [
        "Stores the change and fires the dependency updated trigger.",
        "Broadcasts realtime dependency and warning signals.",
      ],
      notes: [
        "`systemId` must be the dependency's source system.",
      ],
      errors: [
        { code: "NOT_FOUND", when: "No dependency has this id, or it does not belong to that source system." },
      ],
      idempotent: true,
    },
    ai: {
      label: "Update dependency",
      effect: "mutate",
      names: {
        "healthCheckRules.healthCheckId": { resource: "healthcheck.healthcheck", noun: "health check" },
      },
      description:
        "Change an existing dependency edge. Get the dependency id and its source system id from {{tool:dependency.listSystemDependencies}}.",
    },
    emits: [
      emitsSignal({
        signal: DEPENDENCY_CHANGED,
        payload: ({
          output,
        }: {
          input: unknown;
          output: {
            id: string;
            sourceSystemId: string;
            targetSystemId: string;
          };
        }) => ({
          dependencyId: output.id,
          sourceSystemId: output.sourceSystemId,
          targetSystemId: output.targetSystemId,
          action: "updated",
        }),
      }),
      emitsSignal({
        signal: DEPENDENCY_WARNINGS_CHANGED,
        payload: ({
          output,
        }: {
          input: unknown;
          output: { sourceSystemId: string };
        }) => ({ affectedSystemIds: [output.sourceSystemId] }),
      }),
    ],
    userType: "authenticated",
    access: [dependencyAccess.dependency.manage],
    // The edge is authorized by its own id: the global `dependency.manage` rule
    // OR a team Editor/Owner role on EVERY system it connects (source AND
    // target). The edge inherits through both systems (configuration kind).
    instanceAccess: { by: "id", idParam: "id" },
    gitops: { kind: "System", idParam: "systemId" },
  })
    .route({ method: "PATCH" })
    .input(UpdateDependencyInputSchema)
    .output(DependencySchema),

  /** Delete a dependency */
  deleteDependency: proc({
    docs: {
      summary: "Delete a dependency",
      sideEffects: [
        "Deletes the edge and fires the dependency deleted trigger.",
        "Broadcasts realtime dependency and warning signals.",
      ],
      notes: [
        "`systemId` must be the dependency's source system.",
        "Returns `success: false` when it does not exist.",
      ],
      idempotent: true,
    },
    ai: {
      label: "Delete dependency",
      effect: "destructive",
      description:
        "Delete a dependency edge. Get the dependency id and its source system id from {{tool:dependency.listSystemDependencies}}.",
    },
    userType: "authenticated",
    access: [dependencyAccess.dependency.manage],
    // The edge is authorized by its own id: the global `dependency.manage` rule
    // OR a team Editor/Owner role on EVERY system it connects (source AND
    // target). The edge inherits through both systems (configuration kind).
    instanceAccess: { by: "id", idParam: "id" },
    gitops: { kind: "System", idParam: "systemId" },
    deletes: { resourceType: dependencyResourceTypes.dependency, idParam: "id" },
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
    docs: {
      summary: "Read the caller's saved node layout for the dependency map",
      description: "Per-user canvas coordinates; UI plumbing with no meaning outside the map view.",
      notes: [
        "Layout is per user, not per dependency.",
      ],
    },
    ai: {
      exclude:
        "Per-user canvas layout coordinates for the dependency map; UI plumbing with no meaning outside the map view.",
    },
    operationType: "query",
    userType: "user",
    access: [dependencyAccess.dependency.read],
    // Per-user layout, not a dependency record: nothing to team-scope.
    instanceAccess: { by: "global" },
  }).output(z.object({ positions: z.array(NodePositionSchema) })),

  /** Save node positions for the dependency map canvas */
  saveNodePositions: proc({
    docs: {
      summary: "Save the caller's node layout for the dependency map",
      sideEffects: [
        "Stores the caller's node coordinates.",
      ],
      notes: [
        "At most 5000 positions per call.",
      ],
      idempotent: true,
    },
    ai: {
      exclude:
        "Per-user canvas layout coordinates for the dependency map; UI plumbing with no meaning outside the map view.",
    },
    operationType: "mutation",
    userType: "user",
    access: [dependencyAccess.dependency.read],
    // Per-user layout, not a dependency record: nothing to team-scope.
    instanceAccess: { by: "global" },
  })
    .input(z.object({ positions: z.array(NodePositionSchema).max(5000) }))
    .output(z.object({ success: z.boolean() })),
};

// Export client definition for type-safe forPlugin usage
// Use: const client = rpcApi.forPlugin(DependencyApi);
export const DependencyApi = createClientDefinition({ plugin: pluginMetadata, contract: dependencyContract });
