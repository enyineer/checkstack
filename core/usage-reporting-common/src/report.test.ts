import { describe, expect, it } from "bun:test";
import {
  bucketize,
  HOME_ROUTE_ID,
  isReportableRouteId,
  levelIncludes,
  MAX_ERROR_FINGERPRINTS,
  RouteIdSchema,
  SCHEMA_VERSION,
  UsageReportSchema,
  UsageReportSchemaV1,
  AnyUsageReportSchema,
  usageReportSchemas,
  normalizeErrorClass,
  ERROR_CLASS_ALLOWLIST,
  USAGE_REPORT_CATEGORIES,
  type UsageReport,
} from "./report";
import { ROUTE_ID_PATTERN } from "./route-id";
import {
  MAX_CLIENT_ERROR_ENTRIES,
  MAX_UI_ROUTE_ENTRIES,
  RecordClientErrorsInputSchema,
  RecordUiEventsInputSchema,
} from "./schemas";

const basicReport = (): UsageReport => ({
  schemaVersion: SCHEMA_VERSION,
  installationId: "5f1c5a5e-8f5b-4c1e-9f0e-2f9f3c0f8a11",
  level: "basic",
  periodStart: "2026-01-01T00:00:00.000Z",
  periodEnd: "2026-01-02T00:00:00.000Z",
  basic: {
    version: "1.0.0",
    deployment: "docker",
    runtime: { bun: "1.3.0", os: "linux", arch: "x64" },
    infrastructure: { queue: "bullmq", cache: "redis" },
    plugins: { firstParty: ["@checkstack/catalog-backend"], thirdPartyCount: 2 },
    sizes: { "catalog.systems": "11-50" },
  },
});

describe("bucketize", () => {
  const cases: Array<[number, string]> = [
    [0, "0"],
    [-3, "0"],
    [Number.NaN, "0"],
    [1, "1-10"],
    [10, "1-10"],
    [11, "11-50"],
    [50, "11-50"],
    [51, "51-200"],
    [200, "51-200"],
    [201, "201-1000"],
    [1000, "201-1000"],
    [1001, "1001+"],
    [5_000_000, "1001+"],
  ];
  for (const [count, bucket] of cases) {
    it(`${count} -> ${bucket}`, () => {
      expect(bucketize({ count })).toBe(bucket as ReturnType<typeof bucketize>);
    });
  }
});

describe("levelIncludes", () => {
  it("is cumulative", () => {
    expect(levelIncludes({ level: "errors", atLeast: "usage" })).toBe(true);
    expect(levelIncludes({ level: "usage", atLeast: "usage" })).toBe(true);
    expect(levelIncludes({ level: "basic", atLeast: "usage" })).toBe(false);
    expect(levelIncludes({ level: "off", atLeast: "basic" })).toBe(false);
  });
});

describe("USAGE_REPORT_CATEGORIES", () => {
  it("lists one category per reportable level with a description", () => {
    expect(USAGE_REPORT_CATEGORIES.map((c) => c.id)).toEqual([
      "basic",
      "usage",
      "errors",
    ]);
    for (const category of USAGE_REPORT_CATEGORIES) {
      expect(category.description.length).toBeGreaterThan(20);
    }
  });
});

describe("UsageReportSchema", () => {
  it("accepts a basic report", () => {
    expect(UsageReportSchema.safeParse(basicReport()).success).toBe(true);
  });

  it("rejects an unknown schema version", () => {
    const report = { ...basicReport(), schemaVersion: 2 };
    expect(UsageReportSchema.safeParse(report).success).toBe(false);
  });

  it("rejects a non-uuid installation id", () => {
    const report = { ...basicReport(), installationId: "my-host.example.com" };
    expect(UsageReportSchema.safeParse(report).success).toBe(false);
  });

  it("rejects an exact size in place of a bucket", () => {
    const report = basicReport();
    report.basic.sizes["catalog.systems"] = "37" as never;
    expect(UsageReportSchema.safeParse(report).success).toBe(false);
  });

  it("rejects feature keys that are not plugin-scoped ids", () => {
    const report: UsageReport = {
      ...basicReport(),
      level: "usage",
      usage: {
        features: { "https://example.com/secret path": 1 },
        ia: {
          routeViews: {},
          navSource: { sidebar: 0, commandPalette: 0, breadcrumb: 0, link: 0, other: 0 },
          legacyRedirects: 0,
          notFound: 0,
        },
      },
    };
    expect(UsageReportSchema.safeParse(report).success).toBe(false);
  });

  it("caps error fingerprints", () => {
    const fingerprint = {
      kind: "backend" as const,
      errorClass: "TypeError" as const,
      locationHash: "0123456789abcdef",
      pluginId: "catalog",
      count: 1,
    };
    const report: UsageReport = {
      ...basicReport(),
      level: "errors",
      errors: {
        fingerprints: Array.from(
          { length: MAX_ERROR_FINGERPRINTS + 1 },
          () => fingerprint,
        ),
      },
    };
    expect(UsageReportSchema.safeParse(report).success).toBe(false);
  });
});

describe("strict basic fields", () => {
  const withBasic = (patch: Record<string, unknown>) => {
    const report = basicReport();
    return { ...report, basic: { ...report.basic, ...patch } };
  };
  it("rejects arbitrary version, runtime and infrastructure strings", () => {
    const reject = (value: unknown) =>
      expect(UsageReportSchema.safeParse(value).success).toBe(false);
    reject(withBasic({ version: "acme internal build 7" }));
    reject(withBasic({ runtime: { bun: "1.3.0", os: "my-host.local", arch: "x64" } }));
    reject(withBasic({ runtime: { bun: "1.3.0", os: "linux", arch: "pentium" } }));
    reject(withBasic({ runtime: { bun: "see /etc/passwd", os: "linux", arch: "x64" } }));
    reject(withBasic({ infrastructure: { queue: "redis.internal.example.com:6379" } }));
    reject(withBasic({ infrastructure: { "weird key": "bullmq" } }));
    reject(withBasic({ plugins: { firstParty: ["@acme/secret"], thirdPartyCount: 0 } }));
  });
  it("accepts semver (with prerelease), a bare tag and unknown", () => {
    for (const version of ["1.0.0", "1.2.3-rc.1", "0.0.0-dev+abc", "main"]) {
      expect(UsageReportSchema.safeParse(withBasic({ version })).success).toBe(true);
    }
    expect(
      UsageReportSchema.safeParse(
        withBasic({ runtime: { bun: "unknown", os: "unknown", arch: "unknown" } }),
      ).success,
    ).toBe(true);
  });
});

describe("error class allowlist", () => {
  it("keeps allowlisted names and folds everything else to Error", () => {
    expect(normalizeErrorClass({ name: "TypeError" })).toBe("TypeError");
    expect(normalizeErrorClass({ name: "AcmeBillingError" })).toBe("Error");
    expect(normalizeErrorClass({ name: undefined })).toBe("Error");
    expect(ERROR_CLASS_ALLOWLIST).toContain("ORPCError");
  });
  it("rejects a non-allowlisted class in a report fingerprint", () => {
    const report: UsageReport = {
      ...basicReport(),
      level: "errors",
      errors: {
        fingerprints: [
          {
            kind: "backend",
            errorClass: "AcmeBillingError" as never,
            locationHash: "0123456789abcdef",
            pluginId: "catalog",
            count: 1,
          },
        ],
      },
    };
    expect(UsageReportSchema.safeParse(report).success).toBe(false);
  });
});

describe("schema versions", () => {
  it("registers the current version and accepts it through the union", () => {
    expect(usageReportSchemas[SCHEMA_VERSION as 1]).toBe(UsageReportSchemaV1);
    expect(AnyUsageReportSchema.safeParse(basicReport()).success).toBe(true);
  });
});

describe("route id vocabulary", () => {
  it("accepts plugin.route ids and rejects paths and free text", () => {
    expect(ROUTE_ID_PATTERN.test("catalog.systems")).toBe(true);
    expect(ROUTE_ID_PATTERN.test("healthcheck.detail-page")).toBe(true);
    expect(ROUTE_ID_PATTERN.test("/systems/123")).toBe(false);
    expect(ROUTE_ID_PATTERN.test("a user typed this")).toBe(false);
    expect(ROUTE_ID_PATTERN.test("catalog")).toBe(false);
  });

  it("accepts the closed shell ids (Home) and nothing like them", () => {
    expect(isReportableRouteId({ routeId: HOME_ROUTE_ID })).toBe(true);
    expect(isReportableRouteId({ routeId: "catalog.systems" })).toBe(true);
    expect(isReportableRouteId({ routeId: "homepage" })).toBe(false);
    expect(isReportableRouteId({ routeId: "Home" })).toBe(false);
    expect(isReportableRouteId({ routeId: "/" })).toBe(false);
    expect(RouteIdSchema.safeParse("home").success).toBe(true);
    expect(RouteIdSchema.safeParse("home page").success).toBe(false);
    expect(
      RecordUiEventsInputSchema.safeParse({
        routeViews: [{ routeId: "home", count: 2 }],
      }).success,
    ).toBe(true);
  });
});

describe("dropped counter", () => {
  it("is optional in the usage section, so older reports still parse", () => {
    const report = basicReport();
    const usage = {
      features: {},
      ia: {
        routeViews: { home: 1 },
        navSource: { sidebar: 0, commandPalette: 0, breadcrumb: 0, link: 0, other: 0 },
        legacyRedirects: 0,
        notFound: 0,
      },
    };
    expect(
      UsageReportSchema.safeParse({ ...report, level: "usage", usage }).success,
    ).toBe(true);
    expect(
      UsageReportSchema.safeParse({
        ...report,
        level: "usage",
        usage: { ...usage, dropped: 7 },
      }).success,
    ).toBe(true);
    expect(
      UsageReportSchema.safeParse({
        ...report,
        level: "usage",
        usage: { ...usage, dropped: -1 },
      }).success,
    ).toBe(false);
  });
});

describe("recordUiEvents input", () => {
  it("accepts a valid batch and defaults the rest", () => {
    const parsed = RecordUiEventsInputSchema.parse({
      routeViews: [{ routeId: "catalog.systems", count: 3 }],
    });
    expect(parsed.navSources).toEqual([]);
    expect(parsed.legacyRedirects).toBe(0);
  });

  it("rejects a route id outside the vocabulary", () => {
    const result = RecordUiEventsInputSchema.safeParse({
      routeViews: [{ routeId: "/systems/abc?q=secret", count: 1 }],
    });
    expect(result.success).toBe(false);
  });

  it("rejects an unknown nav source", () => {
    const result = RecordUiEventsInputSchema.safeParse({
      navSources: [{ source: "my-custom-source", count: 1 }],
    });
    expect(result.success).toBe(false);
  });

  it("caps the batch size", () => {
    const result = RecordUiEventsInputSchema.safeParse({
      routeViews: Array.from({ length: MAX_UI_ROUTE_ENTRIES + 1 }, () => ({
        routeId: "catalog.systems",
        count: 1,
      })),
    });
    expect(result.success).toBe(false);
  });
});

describe("recordClientErrors input", () => {
  const entry = {
    errorClass: "TypeError",
    locationHash: "0123456789abcdef",
    pluginId: "catalog",
    count: 2,
  };
  it("accepts fingerprints", () => {
    expect(RecordClientErrorsInputSchema.safeParse({ errors: [entry] }).success).toBe(true);
  });
  it("rejects a message-like errorClass and a non-hash location", () => {
    expect(
      RecordClientErrorsInputSchema.safeParse({
        errors: [{ ...entry, errorClass: "Cannot read properties of undefined" }],
      }).success,
    ).toBe(false);
    expect(
      RecordClientErrorsInputSchema.safeParse({
        errors: [{ ...entry, locationHash: "src/pages/Home.tsx:12" }],
      }).success,
    ).toBe(false);
  });
  it("caps the batch size", () => {
    expect(
      RecordClientErrorsInputSchema.safeParse({
        errors: Array.from({ length: MAX_CLIENT_ERROR_ENTRIES + 1 }, () => entry),
      }).success,
    ).toBe(false);
  });
});
