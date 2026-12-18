import { describe, expect, it } from "bun:test";
import {
  refKey,
  type FollowGraph,
  type FollowSubject,
} from "../core/notification-common/src/index.ts";
import { catalogSystemTarget } from "../core/catalog-common/src/index.ts";
import { incidentFollowSubject, incidentTarget } from "../core/incident-common/src/index.ts";
import {
  maintenanceFollowSubject,
  maintenanceTarget,
} from "../core/maintenance-common/src/index.ts";
import { healthCheckTarget } from "../core/healthcheck-common/src/index.ts";
import { healthCheckProblemAbout } from "../core/healthcheck-backend/src/health-problem-notification.ts";
import {
  principalKey,
  type NotificationResourceAccessResolver,
} from "../core/notification-backend-api/src/index.ts";
import { filterTeamRecipientsByReadAccess } from "../core/notification-backend/src/follow-engine.ts";

/**
 * Guard (team channels, parent governance): incidents, maintenances and health
 * checks have no read resolver of their own; a team channel hears about one
 * only through the catalog systems it is about. This pins, with the REAL
 * subject builders the dispatchers use, that (1) each target declares the
 * catalog system as its parent type, (2) each dispatched subject carries its
 * systems as parents, and (3) the team read filter therefore delivers exactly
 * when the team may read one of those systems.
 */
const PARENT_GOVERNED = [
  {
    name: "incident",
    target: incidentTarget,
    subject: (systemIds: string[]) => incidentFollowSubject({ incidentId: "i1", systemIds }),
  },
  {
    name: "maintenance",
    target: maintenanceTarget,
    subject: (systemIds: string[]) =>
      maintenanceFollowSubject({ maintenanceId: "m1", systemIds }),
  },
  {
    name: "health check",
    target: healthCheckTarget,
    subject: (systemIds: string[]) => {
      const [subject] = healthCheckProblemAbout({
        systemId: systemIds[0] ?? "",
        configurationId: "c1",
      });
      if (!subject) throw new Error("no subject");
      return subject;
    },
  },
];

/** The catalog resolver as a team sees it: team t_grant reads system "a" only. */
const catalogResolver: NotificationResourceAccessResolver = {
  targetTypeIds: [catalogSystemTarget.targetTypeId],
  filterReadable: async ({ principals, resourceKeys }) =>
    new Map(
      principals.map((p) => [
        principalKey(p),
        new Set(p.kind === "team" && p.teamId === "t_grant" ? resourceKeys.filter((k) => k === "a") : []),
      ]),
    ),
};

function graphOf(subject: FollowSubject): FollowGraph {
  return {
    parentsOf: (ref) => (refKey(ref) === refKey(subject) ? (subject.parents ?? []) : []),
  };
}

async function deliveredTo({
  subject,
  teamIds,
}: {
  subject: FollowSubject;
  teamIds: string[];
}): Promise<string[]> {
  return filterTeamRecipientsByReadAccess({
    recipients: new Map(teamIds.map((teamId) => [teamId, [subject]])),
    graph: graphOf(subject),
    resolverFor: (targetTypeId) =>
      targetTypeId === catalogSystemTarget.targetTypeId ? catalogResolver : undefined,
    onError: () => {},
  });
}

describe("parent-governed notification targets", () => {
  for (const { name, target, subject } of PARENT_GOVERNED) {
    it(`${name}: the target's parent type is the catalog system`, () => {
      expect(target.parents?.targetTypeId).toBe(catalogSystemTarget.targetTypeId);
    });

    it(`${name}: the dispatched subject carries its system as a parent`, () => {
      const built = subject(["a"]);
      expect(built.targetTypeId).toBe(target.targetTypeId);
      expect(built.parents).toEqual([
        { targetTypeId: catalogSystemTarget.targetTypeId, resourceKey: "a" },
      ]);
    });

    it(`${name}: a team reading the system receives it, others do not`, async () => {
      expect(await deliveredTo({ subject: subject(["a"]), teamIds: ["t_grant", "t_none"] })).toEqual([
        "t_grant",
      ]);
      expect(await deliveredTo({ subject: subject(["b"]), teamIds: ["t_grant", "t_none"] })).toEqual(
        [],
      );
    });
  }
});
