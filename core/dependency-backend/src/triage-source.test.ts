import { describe, expect, test } from "bun:test";
import type { InferClient } from "@checkstack/common";
import { CatalogApi } from "@checkstack/catalog-common";
import { HealthCheckApi } from "@checkstack/healthcheck-common";
import { type Dependency } from "@checkstack/dependency-common";
import {
  createDependencyTriageSource,
  DEPENDENCY_TRIAGE_SOURCE_ID,
  deriveDependencyTriageDrafts,
} from "./triage-source";
import { DependencyService } from "./services/dependency-service";
import { WarningEvaluationService } from "./services/warning-evaluation-service";

function makeDependency(overrides: Partial<Dependency>): Dependency {
  return {
    id: "dep-1",
    sourceSystemId: "downstream",
    targetSystemId: "upstream",
    impactType: "critical",
    transitive: false,
    label: null,
    createdAt: new Date(),
    updatedAt: new Date(),
    ...overrides,
  };
}

function stubService(deps: Dependency[]): DependencyService {
  return {
    getAllDependencies: async () => deps,
  } as unknown as DependencyService;
}

function stubCatalogClient(
  systems: Array<{ id: string; name: string }>,
): InferClient<typeof CatalogApi> {
  return {
    listSystems: async () => ({ systems }),
  } as unknown as InferClient<typeof CatalogApi>;
}

type Health = Record<
  string,
  {
    status: "healthy" | "degraded" | "unhealthy";
    checkStatuses: [];
    environments?: Record<string, { status: string; checkStatuses: [] }>;
  }
>;

function stubHealthCheckClient(
  health: Health,
): InferClient<typeof HealthCheckApi> {
  return {
    getBulkSystemHealthMatrix: async () => ({
      statuses: Object.fromEntries(
        Object.entries(health).map(([id, entry]) => [
          id,
          { environments: {}, ...entry },
        ]),
      ),
    }),
  } as unknown as InferClient<typeof HealthCheckApi>;
}

function build({
  deps,
  systems,
  health,
}: {
  deps: Dependency[];
  systems: Array<{ id: string; name: string }>;
  health: Health;
}) {
  return createDependencyTriageSource({
    service: stubService(deps),
    warningService: new WarningEvaluationService(),
    catalogClient: stubCatalogClient(systems),
    healthCheckClient: stubHealthCheckClient(health),
  });
}

describe("dependency triage source", () => {
  test("exposes its qualified source id", () => {
    expect(build({ deps: [], systems: [], health: {} }).id).toBe(
      DEPENDENCY_TRIAGE_SOURCE_ID,
    );
  });

  test("reports one issue per affected upstream, caused by the upstream", async () => {
    const source = build({
      deps: [
        makeDependency({
          id: "dep-down",
          sourceSystemId: "downstream",
          targetSystemId: "up",
          impactType: "critical",
        }),
      ],
      systems: [
        { id: "downstream", name: "Downstream" },
        { id: "up", name: "Up" },
      ],
      health: { up: { status: "unhealthy", checkStatuses: [] } },
    });

    const drafts = await source.readAll();
    // Only the downstream system has a warning; the upstream itself is absent.
    expect(drafts).toHaveLength(1);
    expect(drafts[0]).toMatchObject({
      systemId: "downstream",
      dedupeKey: "up",
      causedBySystemId: "up",
      kind: "dependency.dependency",
      severity: "error",
    });
    expect(drafts[0].title).toContain("Up");
  });

  test("reports a dependency that counts only in one environment", async () => {
    const source = build({
      deps: [
        makeDependency({
          sourceSystemId: "api",
          targetSystemId: "db",
          healthCheckRules: [
            {
              id: "r1",
              dependencyId: "dep-1",
              healthCheckId: null,
              environmentId: "prod",
              overrideImpactType: "critical",
            },
          ],
        }),
      ],
      systems: [
        { id: "api", name: "Payment API" },
        { id: "db", name: "Payment DB" },
      ],
      health: {
        db: {
          status: "unhealthy",
          checkStatuses: [],
          environments: { prod: { status: "unhealthy", checkStatuses: [] } },
        },
      },
    });
    const drafts = await source.readAll();
    expect(drafts.map((d) => [d.systemId, d.severity])).toEqual([
      ["api", "error"],
    ]);
  });

  test("no dependencies: no issues", async () => {
    expect(await build({ deps: [], systems: [], health: {} }).readAll()).toEqual(
      [],
    );
  });
});

describe("deriveDependencyTriageDrafts", () => {
  test("splits a warning with two upstreams into two issues", () => {
    const drafts = deriveDependencyTriageDrafts({
      warnings: {
        d: {
          systemId: "d",
          derivedState: "degraded",
          affectedUpstreams: [
            {
              systemId: "u1",
              systemName: "U1",
              ownStatus: "degraded",
              impactType: "degraded",
              dependencyLabel: "uses DB",
            },
            {
              systemId: "u2",
              systemName: "U2",
              ownStatus: "down",
              impactType: "degraded",
              dependencyLabel: null,
            },
          ],
        },
      },
    });
    expect(drafts.map((d) => [d.dedupeKey, d.severity, d.detail])).toEqual([
      ["u1", "warn", "uses DB"],
      ["u2", "warn", "Dependency degraded"],
    ]);
  });
});
