import { describe, expect, it, mock } from "bun:test";
import { foreignResourceType } from "@checkstack/common";
import { releaseDeletedGrants, resolveDeletedIds } from "./release-grants";

describe("resolveDeletedIds", () => {
  it("reads a single id from the declared input path", () => {
    expect(
      resolveDeletedIds({
        deletes: { resourceType: foreignResourceType({ qualified: "incident.incident" }), idParam: "id" },
        input: { id: "i1" },
        output: undefined,
      }),
    ).toEqual(["i1"]);
    expect(
      resolveDeletedIds({
        deletes: { resourceType: foreignResourceType({ qualified: "catalog.environment" }), idParam: "ref.environmentId" },
        input: { ref: { environmentId: "e1" } },
        output: undefined,
      }),
    ).toEqual(["e1"]);
  });

  it("ignores a missing or empty id", () => {
    const deletes = { resourceType: foreignResourceType({ qualified: "x.y" }), idParam: "id" };
    expect(resolveDeletedIds({ deletes, input: {}, output: undefined })).toEqual([]);
    expect(resolveDeletedIds({ deletes, input: { id: "" }, output: undefined })).toEqual([]);
    expect(resolveDeletedIds({ deletes, input: undefined, output: undefined })).toEqual([]);
  });

  it("a bulk delete releases only the ids reported deleted or not found", () => {
    expect(
      resolveDeletedIds({
        deletes: { resourceType: foreignResourceType({ qualified: "incident.incident" }), resultsKey: "results" },
        input: { ids: ["a", "b", "c", "d"] },
        output: {
          results: [
            { id: "a", status: "deleted" },
            { id: "b", status: "forbidden" },
            { id: "c", status: "notFound" },
            { id: "d", status: "failed" },
          ],
        },
      }),
    ).toEqual(["a", "c"]);
  });

  it("returns nothing when the declared results list is absent", () => {
    expect(
      resolveDeletedIds({
        deletes: { resourceType: foreignResourceType({ qualified: "x.y" }), resultsKey: "results" },
        input: {},
        output: { other: 1 },
      }),
    ).toEqual([]);
  });
});

describe("releaseDeletedGrants", () => {
  const logger = () => ({ warn: mock(() => {}) });

  it("deletes the grants of each deleted object under the declared type", async () => {
    const deleteObjectRelations = mock(
      (_args: { objectType: string; objectId: string }) => Promise.resolve(),
    );
    await releaseDeletedGrants({
      deletes: { resourceType: foreignResourceType({ qualified: "slo.slo" }), resultsKey: "results" },
      input: {},
      output: { results: [{ id: "a", status: "deleted" }, { id: "b", status: "deleted" }] },
      auth: { deleteObjectRelations },
      logger: logger(),
    });
    expect(deleteObjectRelations.mock.calls).toEqual([
      [{ objectType: "slo.slo", objectId: "a" }],
      [{ objectType: "slo.slo", objectId: "b" }],
    ]);
  });

  it("swallows an auth failure (the delete already succeeded) and keeps going", async () => {
    const deleteObjectRelations = mock(({ objectId }: { objectType: string; objectId: string }) =>
      objectId === "a" ? Promise.reject(new Error("boom")) : Promise.resolve(),
    );
    const log = logger();
    await releaseDeletedGrants({
      deletes: { resourceType: foreignResourceType({ qualified: "slo.slo" }), resultsKey: "results" },
      input: {},
      output: { results: [{ id: "a", status: "deleted" }, { id: "b", status: "deleted" }] },
      auth: { deleteObjectRelations },
      logger: log,
    });
    expect(deleteObjectRelations).toHaveBeenCalledTimes(2);
    expect(log.warn).toHaveBeenCalledTimes(1);
  });
});
