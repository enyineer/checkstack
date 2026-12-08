import { describe, expect, it } from "bun:test";
import type { SystemSituation } from "@checkstack/catalog-common";
import {
  declareIncidentHref,
  incidentsTabState,
  pickBannerIncident,
  shouldOfferDeclare,
  systemIncidentsQueryInput,
} from "./system-hub.logic";

function situation({
  status,
  incidents = [],
}: {
  status: SystemSituation["status"];
  incidents?: SystemSituation["response"]["incidents"];
}): SystemSituation {
  return {
    status,
    since: null,
    sinceEnvironmentId: null,
    environments: [],
    failing: [],
    response: { incidents, maintenances: [] },
    reach: { downstream: [], hiddenDownstreamCount: 0, statusPageComponents: [] },
    coverage: [],
  } as unknown as SystemSituation;
}

function incident({
  id,
  forcesStatus = false,
  lastUpdateAt = null,
}: {
  id: string;
  forcesStatus?: boolean;
  lastUpdateAt?: Date | null;
}): SystemSituation["response"]["incidents"][number] {
  return {
    id,
    reference: `INC-${id}`,
    title: id,
    status: "investigating",
    severity: "major",
    forcesStatus,
    lastUpdateAt,
    href: `/incidents/${id}`,
  };
}

describe("incidentsTabState", () => {
  it("counts every incident and the unresolved ones as problems", () => {
    expect(
      incidentsTabState({
        incidents: [{ status: "resolved" }, { status: "investigating" }],
        loading: false,
      }),
    ).toEqual({ visible: true, count: 2, problemCount: 1, loading: false });
  });

  it("is hidden without incidents", () => {
    expect(incidentsTabState({ incidents: undefined, loading: true })).toEqual({
      visible: false,
      count: 0,
      problemCount: 0,
      loading: true,
    });
  });
});

describe("pickBannerIncident", () => {
  it("prefers the incident that forces the status", () => {
    const picked = pickBannerIncident({
      situation: situation({
        status: "down",
        incidents: [
          incident({ id: "1", lastUpdateAt: new Date(2000) }),
          incident({ id: "2", forcesStatus: true }),
        ],
      }),
    });
    expect(picked?.id).toBe("2");
  });

  it("otherwise picks the most recently updated", () => {
    const picked = pickBannerIncident({
      situation: situation({
        status: "down",
        incidents: [
          incident({ id: "1", lastUpdateAt: new Date(1000) }),
          incident({ id: "2", lastUpdateAt: new Date(2000) }),
        ],
      }),
    });
    expect(picked?.id).toBe("2");
  });

  it("returns undefined without incidents", () => {
    expect(pickBannerIncident({ situation: undefined })).toBeUndefined();
  });
});

describe("shouldOfferDeclare", () => {
  it("offers declare when failing with nothing declared", () => {
    expect(shouldOfferDeclare({ situation: situation({ status: "down" }) })).toBe(true);
    expect(
      shouldOfferDeclare({ situation: situation({ status: "degraded" }) }),
    ).toBe(true);
  });

  it("does not offer it when up or already declared", () => {
    expect(shouldOfferDeclare({ situation: situation({ status: "up" }) })).toBe(false);
    expect(
      shouldOfferDeclare({
        situation: situation({ status: "down", incidents: [incident({ id: "1" })] }),
      }),
    ).toBe(false);
    expect(shouldOfferDeclare({ situation: undefined })).toBe(false);
  });
});

describe("hrefs and inputs", () => {
  it("builds the scoped create link and the shared query input", () => {
    expect(declareIncidentHref({ systemId: "s 1" })).toBe(
      "/incidents?action=create&system=s%201",
    );
    expect(systemIncidentsQueryInput({ systemId: "s1" })).toEqual({
      systemId: "s1",
      includeResolved: true,
    });
  });
});
