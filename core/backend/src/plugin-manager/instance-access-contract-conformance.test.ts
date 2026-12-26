import { describe, expect, it } from "bun:test";
import { Glob } from "bun";
import path from "node:path";
import type { AnyContractRouter } from "@orpc/contract";
import { validatePluginContract } from "@checkstack/backend-api/host";

/**
 * Whole-repo conformance for the REAL RPC contracts (the boot-time validator's
 * unit tests use synthetic contracts). Two guarantees the per-contract boot
 * validator cannot give on its own:
 *
 *  1. Every shipped `*-common` contract is boot-valid - i.e. no procedure would
 *     trip `validatePluginContract` when the plugin manager loads it
 *     (fail-open on a scopable type, an id param that names no input field,
 *     a listFilter without exactly one access rule).
 *
 *  2. Cross-contract parent-type integrity: a `parent`/`parentRecord` type (or
 *     `create.parent.type`) names a type that is ACTUALLY team-scoped by
 *     some contract in the repo. The boot validator only sees ONE contract, so a
 *     parent that lives in another plugin (e.g. healthcheck's `associateSystem`
 *     scoping on `catalog.system`) can be typo'd to a dangling type and still
 *     pass boot - then every team grant check against it fails closed forever.
 *     This mirrors the frontend guard in `scripts/check-manage-capabilities.ts`.
 */

const REPO_ROOT = path.resolve(import.meta.dir, "../../../..");
const CONTRACT_GLOBS = [
  "core/*-common/src/rpc-contract.ts",
  "plugins/*-common/src/rpc-contract.ts",
];

interface InstanceAccess {
  by: string;
  /** `id` */
  idParam?: string;
  /** `record` */
  key?: string;
  /** `parent` / `parentRecord` */
  type?: string;
  /** `create` */
  parent?: { type?: string };
  alsoAcceptCreatorOf?: string[];
  /** `bulk` */
  idsParam?: string;
}
interface ProcMeta {
  userType?: string;
  accessNote?: { summary: string };
  access?: Array<{
    resource: string;
    pluginId: string;
    qualifiedId?: string;
    /** Set on rules minted by `defineResource` (a team-scopable type). */
    teamScopable?: boolean;
  }>;
  instanceAccess?: InstanceAccess;
  deletes?: { resourceType: string; idParam?: string; resultsKey?: string };
}

function isRecord(v: unknown): v is Record<string, unknown> {
  return typeof v === "object" && v !== null;
}

function procMeta(proc: unknown): ProcMeta | undefined {
  if (!isRecord(proc)) return undefined;
  const orpc = proc["~orpc"];
  if (!isRecord(orpc)) return undefined;
  return isRecord(orpc.meta) ? (orpc.meta as ProcMeta) : undefined;
}

/** A contract export is a plain object whose values are procs with meta. */
function asContract(value: unknown): Record<string, unknown> | undefined {
  if (!isRecord(value) || Array.isArray(value)) return undefined;
  const procs = Object.values(value);
  return procs.some((p) => procMeta(p)) ? (value as Record<string, unknown>) : undefined;
}

async function collectContracts(): Promise<
  Array<{ file: string; pluginId: string; contract: Record<string, unknown> }>
> {
  const found: Array<{
    file: string;
    pluginId: string;
    contract: Record<string, unknown>;
  }> = [];
  for (const pattern of CONTRACT_GLOBS) {
    for await (const file of new Glob(pattern).scan({ cwd: REPO_ROOT })) {
      const mod = (await import(path.resolve(REPO_ROOT, file))) as Record<
        string,
        unknown
      >;
      for (const exported of Object.values(mod)) {
        const contract = asContract(exported);
        if (!contract) continue;
        // pluginId only labels error messages; the access rules carry it.
        const firstMeta = Object.values(contract)
          .map((p) => procMeta(p))
          .find((m) => m?.access?.length);
        const pluginId = firstMeta?.access?.[0]?.pluginId ?? file;
        found.push({ file, pluginId, contract });
      }
    }
  }
  return found;
}

const contracts = await collectContracts();

// The authoritative team-scopable set: every type a contract keys real grants
// on. Derived exactly like the RPC middleware / the frontend guard: a scoping
// mode (id/listFilter/record/create/..., NOT `{ by: "global" }`) marks each of
// its access-rule types scopable; a parent/parentRecord marks its parent type.
const teamScopableTypes = new Set<string>();
for (const { contract } of contracts) {
  for (const proc of Object.values(contract)) {
    const meta = procMeta(proc);
    const ia = meta?.instanceAccess;
    if (!ia || ia.by === "global") continue;
    if ((ia.by === "parent" || ia.by === "parentRecord") && ia.type) {
      teamScopableTypes.add(ia.type);
      continue;
    }
    for (const rule of meta?.access ?? []) {
      teamScopableTypes.add(`${rule.pluginId}.${rule.resource}`);
    }
  }
}

describe("RPC contract instanceAccess conformance (whole repo)", () => {
  it("discovers the shipped contracts", () => {
    // Guard against a broken glob silently asserting nothing.
    expect(contracts.length).toBeGreaterThan(5);
    expect(teamScopableTypes.size).toBeGreaterThan(5);
  });

  it("every shipped contract is boot-valid (validatePluginContract)", () => {
    const problems = contracts.flatMap(({ pluginId, contract }) =>
      validatePluginContract({
        pluginId,
        // The validator only reads `~orpc.meta` and the input schema.
        contract: contract as unknown as AnyContractRouter,
        registeredRuleIds: new Set(),
        registeredResourceTypes: new Set(),
      }).filter(
        // Registrations are not visible in a contract; the boot checks those.
        ({ code }) => code !== "CSP401" && code !== "CSP410",
      ),
    );
    expect(problems).toEqual([]);
  });

  // Modes that authorize against the RULE'S OWN resource type: the ids they
  // check are looked up as grants on `<rule.pluginId>.<rule.resource>`.
  const OWN_TYPE_MODES = new Set(["id", "record", "listFilter", "bulk", "type", "create"]);

  it("a procedure scoped on its rule's own type uses a team-scopable rule (defineResource)", () => {
    // A standalone rule (`defineAccessRule`, e.g. `healthcheck.status`) keys
    // grants on a type nobody can hold a grant on: team-grant holders are
    // refused and privacy markers on the real type are never consulted.
    // `getAggregatedHistory` once checked configuration ids against
    // `healthcheck.healthcheck.status` this way. Scope such a read on the
    // object it is about instead (`parent` / `parentRecord`).
    const bad: string[] = [];
    for (const { file, contract } of contracts) {
      for (const [name, proc] of Object.entries(contract)) {
        const meta = procMeta(proc);
        const ia = meta?.instanceAccess;
        if (!ia || !OWN_TYPE_MODES.has(ia.by)) continue;
        for (const rule of meta?.access ?? []) {
          if (rule.teamScopable !== true) {
            bad.push(
              `${file} :: ${name} (${ia.by}) -> ${rule.qualifiedId ?? `${rule.pluginId}.${rule.resource}`} is not a defineResource rule`,
            );
          }
        }
      }
    }
    expect(bad).toEqual([]);
  });

  it("an id / record / bulk param named after another team-scoped type is not checked against the rule's type", () => {
    // `{ by: "id", idParam: "systemId" }` under an incident rule would look the
    // SYSTEM id up as an incident grant: a mismatch that refuses every team
    // holder. Such ids belong to `parent` / `parentRecord` on that type.
    const definedTypes = new Set<string>();
    for (const { contract } of contracts) {
      for (const proc of Object.values(contract)) {
        for (const rule of procMeta(proc)?.access ?? []) {
          if (rule.teamScopable) definedTypes.add(`${rule.pluginId}.${rule.resource}`);
        }
      }
    }
    // noun -> types, e.g. "system" -> {catalog.system}; "stream" names one
    // type per stream plugin, so a "streamId" is fine under any of them.
    const typesByNoun = new Map<string, Set<string>>();
    for (const type of definedTypes) {
      const noun = type.slice(type.indexOf(".") + 1);
      const types = typesByNoun.get(noun) ?? new Set<string>();
      types.add(type);
      typesByNoun.set(noun, types);
    }
    expect([...(typesByNoun.get("system") ?? [])]).toEqual(["catalog.system"]);

    const nounOf = (param: string): string | undefined => {
      const last = param.split(".").at(-1) ?? param;
      const match = /^(.+?)Ids?$/.exec(last);
      return match?.[1]?.toLowerCase();
    };
    const bad: string[] = [];
    for (const { file, contract } of contracts) {
      for (const [name, proc] of Object.entries(contract)) {
        const meta = procMeta(proc);
        const ia = meta?.instanceAccess;
        if (!ia) continue;
        const param =
          ia.by === "id" ? ia.idParam : ia.by === "bulk" ? ia.idsParam : ia.by === "record" ? ia.key : undefined;
        if (!param) continue;
        const noun = nounOf(param);
        const namedTypes = noun ? typesByNoun.get(noun) : undefined;
        if (!namedTypes) continue;
        for (const rule of meta?.access ?? []) {
          const ruleType = `${rule.pluginId}.${rule.resource}`;
          if (!namedTypes.has(ruleType)) {
            bad.push(
              `${file} :: ${name} (${ia.by} "${param}") checks ${[...namedTypes].join("/")} ids as ${ruleType} grants`,
            );
          }
        }
      }
    }
    expect(bad).toEqual([]);
  });

  it("the cross-cutting status run reads stay handler-enforced, never `{ by: \"global\" }`", () => {
    // `{ by: "global" }` refused every team-grant holder without the global
    // `healthcheck.status` rule. The decision lives in the handler
    // (status-run-scope.ts, pinned per principal by status-run-scope.test.ts)
    // and is documented by an accessNote; reverting to a global-only rule
    // reintroduces the 403.
    for (const proc of ["getHistory", "getRunStats"]) {
      const meta = metaOf({ plugin: "healthcheck", proc });
      expect(meta?.access).toEqual([]);
      expect(meta?.instanceAccess).toBeUndefined();
      expect(meta?.accessNote?.summary).toContain("team grant");
    }
  });

  it("no `{ by: \"global\" }` procedure is reachable by anonymous visitors on a status rule", () => {
    // A public status read gated `global` is the exact rlac.md trap: team-grant
    // holders without the global rule are refused. Scope it (parent /
    // parentRecord) or enforce it in the handler with an accessNote.
    const bad: string[] = [];
    for (const { file, contract } of contracts) {
      for (const [name, proc] of Object.entries(contract)) {
        const meta = procMeta(proc);
        if (meta?.instanceAccess?.by !== "global" || meta.userType !== "public") continue;
        if ((meta.access ?? []).some((rule) => rule.qualifiedId === "healthcheck.healthcheck.status.read")) {
          bad.push(`${file} :: ${name}`);
        }
      }
    }
    expect(bad).toEqual([]);
  });

  it("every parent / create.parent / create.alsoAcceptCreatorOf type is team-scoped somewhere", () => {
    const danglers: string[] = [];
    for (const { file, contract } of contracts) {
      for (const [name, proc] of Object.entries(contract)) {
        const ia = procMeta(proc)?.instanceAccess;
        const parents = [
          ia?.by === "parent" || ia?.by === "parentRecord" ? ia.type : undefined,
          ia?.by === "create" ? ia.parent?.type : undefined,
          // A sibling create-gate type MUST also be a real scoped type, or its
          // `creator` grant could never be granted and the gate is dead.
          ...(ia?.by === "create" ? (ia.alsoAcceptCreatorOf ?? []) : []),
        ].filter((t): t is string => typeof t === "string");
        for (const parent of parents) {
          if (!teamScopableTypes.has(parent)) {
            danglers.push(`${file} :: ${name} -> parent "${parent}"`);
          }
        }
      }
    }
    // A dangling parent/sibling type means the grant check keys on a type no
    // contract team-scopes, so it fails closed forever. Print the offenders.
    expect(danglers).toEqual([]);
  });

  // Deleting a team-scoped object must drop its team grants (the platform does
  // it from the `deletes` declaration), otherwise the team page keeps listing a
  // grant on an object that no longer exists. Per type: each delete procedure
  // below declares the qualified type its grants are keyed on.
  const DELETE_PROCS: Array<{ plugin: string; proc: string; type: string; id: string }> = [
    { plugin: "catalog", proc: "deleteSystem", type: "catalog.system", id: "id" },
    { plugin: "catalog", proc: "deleteGroup", type: "catalog.group", id: "id" },
    { plugin: "catalog", proc: "deleteEnvironment", type: "catalog.environment", id: "environmentId" },
    { plugin: "incident", proc: "deleteIncident", type: "incident.incident", id: "id" },
    { plugin: "maintenance", proc: "deleteMaintenance", type: "maintenance.maintenance", id: "id" },
    { plugin: "healthcheck", proc: "deleteConfiguration", type: "healthcheck.healthcheck", id: "id" },
    { plugin: "slo", proc: "deleteObjective", type: "slo.slo", id: "id" },
    { plugin: "dependency", proc: "deleteDependency", type: "dependency.dependency", id: "id" },
    { plugin: "dashboards", proc: "deleteDashboard", type: "dashboards.dashboard", id: "id" },
    { plugin: "status-page", proc: "deleteStatusPage", type: "statuspage.page", id: "id" },
    { plugin: "automation", proc: "deleteAutomation", type: "automation.automation", id: "id" },
    { plugin: "telemetry", proc: "deleteSource", type: "telemetry.source", id: "id" },
    { plugin: "tracestream", proc: "deleteStream", type: "tracestream.stream", id: "id" },
    { plugin: "logstream", proc: "deleteStream", type: "logstream.stream", id: "id" },
    { plugin: "metricstream", proc: "deleteStream", type: "metricstream.stream", id: "id" },
    { plugin: "secrets", proc: "deleteSecret", type: "secrets.secret", id: "name" },
  ];

  const metaOf = ({ plugin, proc }: { plugin: string; proc: string }) => {
    const entry = contracts.find(
      (c) =>
        c.file.includes(`/${plugin}-common/`) &&
        procMeta(c.contract[proc]) !== undefined,
    );
    return entry ? procMeta(entry.contract[proc]) : undefined;
  };

  for (const expected of DELETE_PROCS) {
    it(`${expected.plugin}.${expected.proc} releases the grants of ${expected.type}`, () => {
      const meta = metaOf(expected);
      expect(meta).toBeDefined();
      expect(meta?.deletes?.resourceType).toBe(expected.type);
      expect(meta?.deletes?.idParam).toBe(expected.id);
      // The id released is the id the caller was authorized against.
      expect(meta?.instanceAccess).toMatchObject({ by: "id", idParam: expected.id });
      expect(teamScopableTypes.has(expected.type)).toBe(true);
    });
  }

  it("bulk deletes release the ids that went, keyed on the same type", () => {
    for (const { plugin, proc, type } of [
      { plugin: "incident", proc: "bulkDeleteIncidents", type: "incident.incident" },
      { plugin: "maintenance", proc: "bulkDeleteMaintenances", type: "maintenance.maintenance" },
      { plugin: "catalog", proc: "bulkDeleteSystems", type: "catalog.system" },
      { plugin: "catalog", proc: "bulkDeleteGroups", type: "catalog.group" },
      { plugin: "catalog", proc: "bulkDeleteEnvironments", type: "catalog.environment" },
    ]) {
      const meta = metaOf({ plugin, proc });
      expect(meta?.deletes?.resourceType).toBe(type);
      expect(meta?.deletes?.resultsKey).toBeDefined();
      expect(meta?.instanceAccess?.by).toBe("bulk");
    }
  });

  it("no team-scoped delete procedure forgets to declare `deletes`", () => {
    // Deleting a CHILD of an object (an update, a log pattern) keeps the
    // parent's grants: those procedures key on the parent id and are listed.
    const CHILD_DELETES = new Set(["deleteUpdate", "deletePattern"]);
    const missing: string[] = [];
    for (const { file, contract } of contracts) {
      for (const [name, proc] of Object.entries(contract)) {
        if (!/^(delete|bulkDelete)[A-Z]/.test(name) || CHILD_DELETES.has(name)) {
          continue;
        }
        const meta = procMeta(proc);
        const ia = meta?.instanceAccess;
        const scoped = ia?.by === "id" || ia?.by === "bulk";
        const rule = meta?.access?.[0];
        if (!scoped || !rule) continue;
        if (!teamScopableTypes.has(`${rule.pluginId}.${rule.resource}`)) continue;
        if (!meta?.deletes) missing.push(`${file} :: ${name}`);
      }
    }
    expect(missing).toEqual([]);
  });

  it("every declared `deletes` type is team-scoped and every id path is an input", () => {
    const bad: string[] = [];
    for (const { file, contract } of contracts) {
      for (const [name, proc] of Object.entries(contract)) {
        const deletes = procMeta(proc)?.deletes;
        if (!deletes) continue;
        if (!teamScopableTypes.has(deletes.resourceType)) {
          bad.push(`${file} :: ${name} -> ${deletes.resourceType} is not team-scoped`);
        }
        if (!deletes.idParam && !deletes.resultsKey) {
          bad.push(`${file} :: ${name} declares neither idParam nor resultsKey`);
        }
      }
    }
    expect(bad).toEqual([]);
  });

  it("every listFilter list scopes exactly one team-scopable type (the migrated former listKey endpoints)", () => {
    const listFilters: string[] = [];
    const bad: string[] = [];
    for (const { file, contract } of contracts) {
      for (const [name, proc] of Object.entries(contract)) {
        const meta = procMeta(proc);
        if (meta?.instanceAccess?.by !== "listFilter") continue;
        listFilters.push(`${file} :: ${name}`);
        const rules = meta.access ?? [];
        const rule = rules[0];
        if (rules.length !== 1 || !rule) {
          bad.push(`${file} :: ${name} has ${rules.length} access rules`);
        } else if (!teamScopableTypes.has(`${rule.pluginId}.${rule.resource}`)) {
          bad.push(`${file} :: ${name} -> ${rule.pluginId}.${rule.resource} is not team-scoped`);
        }
      }
    }
    expect(bad).toEqual([]);
    // 34 endpoints used the removed `listKey` post-filter; they all moved here.
    expect(listFilters.length).toBeGreaterThanOrEqual(34);
  });

  it("a keyed-map output over SYSTEM ids is authorized on catalog.system, never on the rule's own type", () => {
    // Bug class: `record` filters keys against grants on the access rule's own
    // type. A bulk read keyed by system id must use `parentRecord` on
    // catalog.system, or the filter checks system ids against a type nobody
    // can hold a grant on (healthcheck.healthcheck.status) and hides rows.
    const bySystem = [
      ["healthcheck", "getBulkRunStats"],
      ["healthcheck", "getBulkSystemHealthStatus"],
      ["healthcheck", "getBulkSystemHeartbeat"],
      ["healthcheck", "getBulkSystemHealthMatrix"],
      ["healthcheck", "getBulkAssignedHealthCheckCounts"],
      ["dependency", "getBulkWarnings"],
    ] as const;
    for (const [plugin, proc] of bySystem) {
      const ia = metaOf({ plugin, proc })?.instanceAccess;
      expect(ia).toMatchObject({ by: "parentRecord", type: "catalog.system" });
    }
    // And every remaining `record` proc names the rule's own, team-scopable type.
    for (const { file, contract } of contracts) {
      for (const [name, p] of Object.entries(contract)) {
        const meta = procMeta(p);
        if (meta?.instanceAccess?.by !== "record") continue;
        const rule = meta.access?.[0];
        expect(
          rule && teamScopableTypes.has(`${rule.pluginId}.${rule.resource}`),
          `${file} :: ${name}`,
        ).toBe(true);
      }
    }
  });

  it("no procedure checks a SYSTEM id against a non-system resource type (repo-wide)", () => {
    // Bug class (dependency.listSystemDependencies / getWarningsForSystem, the
    // system hub's old `rule` mode): a per-system read keyed by `systemId` but
    // authorized with `{ by: "id" }` on the feature's own type. No grant is
    // ever keyed by a system id on another type, so team members of the system
    // get a 403 and a global reader bypasses the system's privacy. The correct
    // modes are `parent` (one system) / `parentRecord` (a map keyed by system)
    // on `catalog.system`. Structural: any id/record/bulk gate whose id input
    // is a system id must be on catalog.system itself.
    const SYSTEM_ID_FIELDS = new Set(["systemId", "systemIds"]);
    const bad: string[] = [];
    let systemKeyedInputs = 0;
    for (const { file, contract } of contracts) {
      for (const [name, proc] of Object.entries(contract)) {
        if ([...SYSTEM_ID_FIELDS].some((f) => inputFieldNames(proc).has(f))) {
          systemKeyedInputs++;
        }
        const meta = procMeta(proc);
        const ia = meta?.instanceAccess;
        const rule = meta?.access?.[0];
        if (!ia || !rule) continue;
        const ruleType = `${rule.pluginId}.${rule.resource}`;
        if (ruleType === "catalog.system") continue;
        const inputKeys = inputFieldNames(proc);
        const keyedBySystem =
          (ia.by === "id" && SYSTEM_ID_FIELDS.has(ia.idParam ?? "")) ||
          (ia.by === "bulk" && SYSTEM_ID_FIELDS.has(ia.idsParam ?? "")) ||
          (ia.by === "record" &&
            [...SYSTEM_ID_FIELDS].some((field) => inputKeys.has(field)));
        if (keyedBySystem) {
          bad.push(
            `${file} :: ${name} -> { by: "${ia.by}" } on ${ruleType} keyed by a system id; use parent/parentRecord on catalog.system`,
          );
        }
      }
    }
    expect(bad).toEqual([]);
    // Input detection works (guards against a vacuous pass).
    expect(systemKeyedInputs).toBeGreaterThan(20);
  });
});

/** Top-level field names of a procedure's (zod object) input, if any. */
function inputFieldNames(proc: unknown): Set<string> {
  if (!isRecord(proc)) return new Set();
  const orpc = proc["~orpc"];
  if (!isRecord(orpc)) return new Set();
  let schema: unknown = orpc.inputSchema;
  // Unwrap `.optional()` / `.nullable()` wrappers to the object.
  for (let depth = 0; depth < 4 && isRecord(schema); depth++) {
    const shape = schema["shape"];
    if (isRecord(shape)) return new Set(Object.keys(shape));
    const def = schema["def"] ?? schema["_def"];
    schema = isRecord(def) ? def["innerType"] : undefined;
  }
  return new Set();
}
