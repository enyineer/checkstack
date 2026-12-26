import { describe, expect, it, mock } from "bun:test";
import { call } from "@orpc/server";
import {
  createInheritanceWorld,
  PRIVATE_MARKER,
  teamRole,
} from "@checkstack/test-utils-backend";
import { filterIdsByReadScope, type ReadScope } from "@checkstack/common";
import { metricstreamResourceTypes } from "@checkstack/metricstream-common";
import { createMetricstreamRouter } from "./router";


/** Applies a read scope to canned rows by id, as the service's query would. */
function inScope<T extends { id: string }>({
  scope,
  items,
}: {
  scope?: ReadScope;
  items: T[];
}): T[] {
  if (!scope) return items;
  const readable = new Set(
    filterIdsByReadScope({ scope, ids: items.map((item) => item.id) }),
  );
  return items.filter((item) => readable.has(item.id));
}

/**
 * Team access inheritance for metric streams, end to end through the REAL
 * router and the platform `autoAuthMiddleware`, over the shared decision engine
 * (see `createInheritanceWorld`).
 *
 * Edge under test: metricstream.stream -> catalog.system, `configuration`. Reading needs
 * a role on ANY linked system; changing the stream or its links needs the
 * Editor role on EVERY linked system; a stream linked only to private systems
 * is hidden from global readers without a team role.
 */

const PLUGIN = "metricstream";
const READ = "metricstream.stream.read";

function stream(id: string) {
  return {
    id,
    name: `Stream ${id}`,
    description: null,
    environmentId: null,
    config: {},
    createdAt: new Date("2026-01-01T00:00:00Z"),
    updatedAt: new Date("2026-01-01T00:00:00Z"),
  };
}

function scenario() {
  const world = createInheritanceWorld({
    childType: metricstreamResourceTypes.stream,
    kind: "configuration",
  });
  world.setTeams({ userId: "ed1", teamIds: ["team-1"] }); // Editor on S1 only
  world.setTeams({ userId: "both", teamIds: ["team-1", "team-2"] }); // Editor on S1 + S2
  world.setTeams({ userId: "view", teamIds: ["team-v"] }); // Viewer on S1
  world.setTeams({ userId: "gina", teamIds: [] }); // global reader, no team
  world.setSystemTuples({
    systemId: "S1",
    tuples: [
      teamRole({ teamId: "team-1", role: "editor" }),
      teamRole({ teamId: "team-v", role: "viewer" }),
    ],
  });
  world.setSystemTuples({
    systemId: "S2",
    tuples: [teamRole({ teamId: "team-2", role: "editor" })],
  });
  world.setSystemTuples({ systemId: "S3", tuples: [PRIVATE_MARKER] });
  // st12 links S1+S2, st3 links only the private S3.
  world.setLinks({ childId: "st12", systemIds: ["S1", "S2"] });
  world.setLinks({ childId: "st3", systemIds: ["S3"] });

  const streams = ["st12", "st3"].map((id) => stream(id));
  // The real service diffs against the persisted set ([S1, S2]) and runs the
  // router-built gate over the ADDED systems only; mirror that here.
  const persistedLinks = mock((_ids: string[]) => {});
  const setSystemLinks = mock(
    async (input: {
      systemIds: string[];
      assertAddedReadable: (added: string[]) => Promise<void>;
    }) => {
      await input.assertAddedReadable(
        input.systemIds.filter((id) => id !== "S1" && id !== "S2"),
      );
      persistedLinks(input.systemIds);
    },
  );
  const updateStream = mock(async ({ id }: { id: string }) => stream(id));
  const deleteStream = mock(async (_input: unknown) => {});
  const service = {
    getStream: async ({ id }: { id: string }) => stream(id),
    listStreams: async ({ scope }: { scope?: ReadScope } = {}) => ({
      streams: inScope({ scope, items: streams }),
    }),
    updateStream,
    deleteStream,
    setSystemLinks,
  } as never;
  const router = createMetricstreamRouter({
    service,
    assertLinkedSystemsReadable: async () => {},
    
  } as never);
  return { world, router, setSystemLinks: persistedLinks, updateStream, deleteStream };
}

describe("metric stream inherits team access from its systems", () => {
  it("a Viewer on a linked system reads the stream but cannot change it", async () => {
    const { world, router, updateStream } = scenario();
    const context = world.caller({ userId: "view", pluginId: PLUGIN });
    await expect(
      call(router.getStream, { id: "st12" }, { context }),
    ).resolves.toMatchObject({ id: "st12" });
    await expect(
      call(router.updateStream, { id: "st12", body: { name: "x" } } as never, {
        context,
      }),
    ).rejects.toThrow();
    expect(updateStream).not.toHaveBeenCalled();
  });

  it("an Editor on S1 only cannot change a stream linked to S1 and S2", async () => {
    const { world, router, deleteStream } = scenario();
    const context = world.caller({ userId: "ed1", pluginId: PLUGIN });
    await expect(
      call(router.deleteStream, { id: "st12" }, { context }),
    ).rejects.toThrow();
    expect(deleteStream).not.toHaveBeenCalled();
  });

  it("Editors on both systems can change it", async () => {
    const { world, router, updateStream } = scenario();
    const context = world.caller({ userId: "both", pluginId: PLUGIN });
    await call(
      router.updateStream,
      { id: "st12", body: { name: "renamed" } } as never,
      { context },
    );
    expect(updateStream).toHaveBeenCalledTimes(1);
  });

  it("a global reader without a team role cannot see a stream of a private system", async () => {
    const { world, router } = scenario();
    const context = world.caller({
      userId: "gina",
      rules: [READ],
      pluginId: PLUGIN,
    });
    await expect(
      call(router.getStream, { id: "st3" }, { context }),
    ).rejects.toThrow();
    await expect(
      call(router.getStream, { id: "st12" }, { context }),
    ).resolves.toMatchObject({ id: "st12" });
  });

  it("the stream list is filtered to what the caller may read", async () => {
    const { world, router } = scenario();
    const reader = world.caller({
      userId: "gina",
      rules: [READ],
      pluginId: PLUGIN,
    });
    const global = await call(router.listStreams, {} as never, {
      context: reader,
    });
    expect(global.streams.map((s) => s.id)).toEqual(["st12"]);
    const viewer = world.caller({ userId: "view", pluginId: PLUGIN });
    const mine = await call(router.listStreams, {} as never, {
      context: viewer,
    });
    expect(mine.streams.map((s) => s.id)).toEqual(["st12"]);
  });

  it("linking needs the Editor role on every system the caller ADDS", async () => {
    const { world, router, setSystemLinks } = scenario();
    // ed1 manages st12? No: st12 also links S2, so ed1 cannot even open the editor.
    const ed1 = world.caller({ userId: "ed1", pluginId: PLUGIN });
    await expect(
      call(
        router.setSystemLinks,
        { streamId: "st12", systemIds: ["S1", "S2"] },
        { context: ed1 },
      ),
    ).rejects.toThrow();
    // "both" holds the Editor role on S1 and S2, but not on S4.
    const both = world.caller({ userId: "both", pluginId: PLUGIN });
    await expect(
      call(
        router.setSystemLinks,
        { streamId: "st12", systemIds: ["S1", "S2", "S4"] },
        { context: both },
      ),
    ).rejects.toThrow();
    expect(setSystemLinks).not.toHaveBeenCalled();
  });
});
