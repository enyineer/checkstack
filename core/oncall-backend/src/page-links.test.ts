import { describe, expect, test } from "bun:test";
import { ORPCError } from "@orpc/server";
import {
  checkPageLinks,
  INCIDENT_NOT_LINKABLE,
  PROBLEM_NOT_LINKABLE,
  type PageLinkReader,
} from "./page-links";

/** A reader for a caller who sees exactly these problems and incidents. */
function readerOf({
  problems = [],
  incidents = [],
}: {
  problems?: string[];
  incidents?: string[];
}): PageLinkReader {
  const all = { pA: "sysA", pB: "sysB" } as const;
  return {
    getProblem: async ({ id }) => {
      if (!problems.includes(id)) throw new ORPCError("NOT_FOUND");
      return { systemId: all[id as keyof typeof all] ?? null };
    },
    getIncident: async ({ id }) => {
      if (!incidents.includes(id)) throw new ORPCError("FORBIDDEN");
      return { systemIds: id === "iA" ? ["sysA"] : ["sysB"] };
    },
  };
}

const PRINCIPALS = {
  "global rule holder": readerOf({
    problems: ["pA", "pB"],
    incidents: ["iA", "iB"],
  }),
  "team grant on system A": readerOf({ problems: ["pA"], incidents: ["iA"] }),
  "no grant": readerOf({}),
  service: readerOf({ problems: ["pA", "pB"], incidents: ["iA", "iB"] }),
};

const check = (
  reader: PageLinkReader,
  links: { problemId?: string; incidentId?: string },
) =>
  checkPageLinks({
    systemId: "sysA",
    problemId: links.problemId,
    incidentId: links.incidentId,
    reader,
  });

describe("checkPageLinks", () => {
  for (const [who, reader] of Object.entries(PRINCIPALS)) {
    const sees = who !== "no grant";

    test(`${who}: the system's own problem and incident`, async () => {
      const verdict = await check(reader, { problemId: "pA", incidentId: "iA" });
      expect(verdict.allowed).toBe(sees);
    });

    test(`${who}: another system's problem or incident is rejected`, async () => {
      expect(await check(reader, { problemId: "pB" })).toEqual({
        allowed: false,
        reason: PROBLEM_NOT_LINKABLE,
      });
      expect(await check(reader, { incidentId: "iB" })).toEqual({
        allowed: false,
        reason: INCIDENT_NOT_LINKABLE,
      });
    });

    test(`${who}: a page without links is allowed`, async () => {
      expect(await check(reader, {})).toEqual({ allowed: true });
    });
  }

  test("a failed read is not a verdict", async () => {
    const reader: PageLinkReader = {
      getProblem: async () => {
        throw new Error("problems is down");
      },
      getIncident: async () => null,
    };
    await expect(check(reader, { problemId: "pA" })).rejects.toThrow(
      "problems is down",
    );
  });
});
